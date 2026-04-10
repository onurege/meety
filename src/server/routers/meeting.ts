import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { Prisma } from "@/generated/prisma/client";
import { protectedProcedure, router } from "../trpc";
import { prisma } from "@/lib/prisma";
import { validateAndNormalizeMeetUrl } from "@/lib/meet-url";
import { MeetingEventType } from "@/lib/meeting-events";
import { getBotRunnerQueue, getTranscriptionQueue, getAnalysisQueue } from "@/workers/queues";
import { audioFileExists } from "@/lib/audio-storage";

// ---------------------------------------------------------------------------
// Active statuses — meetings in these states hold an active lock.
// A meeting in Completed or Failed has released its lock already.
// ---------------------------------------------------------------------------

const ACTIVE_STATUSES = [
  "Scheduled",
  "BotJoining",
  "InMeeting",
  "Processing",
] as const;

// ---------------------------------------------------------------------------
// Stale-lock threshold.
// A MeetingActiveLock whose meeting has not updated in this many ms AND is
// still in a pre-join state (Scheduled or BotJoining) is considered orphaned
// — the bot-runner process died before it could start or finish.
// Default: 2 hours.  Override with STALE_LOCK_THRESHOLD_MS env var.
// ---------------------------------------------------------------------------

const STALE_LOCK_THRESHOLD_MS =
  parseInt(process.env.STALE_LOCK_THRESHOLD_MS ?? "", 10) ||
  2 * 60 * 60 * 1000; // 2 hours

// Statuses that indicate the pipeline has not yet meaningfully started.
// A lock held while the meeting is in one of these states AND older than the
// threshold is eligible for stale-lock clearance.
const STALE_ELIGIBLE_STATUSES = ["Scheduled", "BotJoining"] as const;

// ---------------------------------------------------------------------------
// create result shape — returned to the frontend so it can branch on mode
// ---------------------------------------------------------------------------

type CreateResult =
  | {
      mode: "created_new_run";
      meetingId: string;
      meetingCode: string;
      status: string;
    }
  | {
      // The submitting user is already the Owner of this active run.
      // No new attachment was created.
      mode: "already_owner_of_active";
      meetingId: string;
      meetingCode: string;
      status: string;
    }
  | {
      // A different user owns the run; this user has been attached as Subscriber.
      mode: "attached_to_existing_run";
      meetingId: string;
      meetingCode: string;
      status: string;
    };

// ---------------------------------------------------------------------------
// Helper: release the active lock for a meeting code.
// Called by bot-runner's updateMeetingStatus when transitioning to a
// terminal state (Completed | Failed).  Exported so bot-runner can import it.
// ---------------------------------------------------------------------------

export async function releaseMeetingActiveLock(
  meetingCode: string,
): Promise<void> {
  await prisma.meetingActiveLock.deleteMany({
    where: { meetingCode },
  });
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export const meetingRouter = router({
  // --------------------------------------------------------------------------
  // create — single active bot per meeting code + multi-user attachment
  //
  // Race-safety: we INSERT into meeting_active_locks first, inside a
  // transaction.  meeting_active_locks.meeting_code is the PK, so two
  // concurrent requests for the same code produce a unique-constraint
  // violation (Prisma error code P2002) on the second one.  We catch that
  // and switch to the attach path.  No application-level read-then-write.
  // --------------------------------------------------------------------------

  create: protectedProcedure
    .input(z.object({ meetUrl: z.string().min(1, "URL is required") }))
    .mutation(async ({ input, ctx }): Promise<CreateResult> => {
      const validation = validateAndNormalizeMeetUrl(input.meetUrl);
      if (!validation.valid || !validation.normalizedUrl || !validation.meetingCode) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: validation.error ?? "Invalid Google Meet URL",
        });
      }

      const { normalizedUrl, meetingCode } = validation;

      // ── Path A: try to acquire the active lock ──────────────────────────
      // Generate the meetingId here so we can insert lock + meeting atomically.
      const newMeetingId = crypto.randomUUID();

      try {
        const meeting = await prisma.$transaction(async (tx) => {
          // 1. Acquire lock — PK conflict throws P2002 if already active
          await tx.meetingActiveLock.create({
            data: {
              meetingCode,
              meetingId: newMeetingId,
            },
          });

          // 2. Create the meeting run
          const m = await tx.meeting.create({
            data: {
              id: newMeetingId,
              meetUrl: normalizedUrl,
              meetingCode,
              title: null,
              createdById: ctx.userId,
              status: "Scheduled",
            },
          });

          // 3. Owner access row
          await tx.meetingAccess.create({
            data: {
              meetingId: m.id,
              userId: ctx.userId,
              role: "Owner",
            },
          });

          // 4. Observability event
          await tx.meetingEvent.create({
            data: {
              meetingId: m.id,
              eventType: MeetingEventType.JobCreated,
              payload: { createdBy: ctx.userId, meetUrl: normalizedUrl } as Prisma.InputJsonValue,
            },
          });

          return m;
        });

        // 5. Enqueue bot job outside the transaction (queue is not transactional)
        await getBotRunnerQueue().add("join-meeting", {
          meetingId: meeting.id,
          meetUrl: normalizedUrl,
        });

        return {
          mode: "created_new_run",
          meetingId: meeting.id,
          meetingCode,
          status: meeting.status,
        };

      } catch (err) {
        // ── Path B: lock already held — check for stale lock, then route ───
        // P2002 = unique constraint violation (PK conflict on meeting_code)
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2002"
        ) {
          // Find the current active lock for this code
          const lock = await prisma.meetingActiveLock.findUnique({
            where: { meetingCode },
          });

          if (!lock) {
            // Lock disappeared between the conflict and this read (race with
            // completion or another stale-lock clearance).  Let the client retry.
            throw new TRPCError({
              code: "CONFLICT",
              message:
                "The active session for this meeting just ended. Please submit again.",
            });
          }

          // Fetch the meeting the lock points at, including updatedAt for the
          // stale-lock check and createdById to distinguish owner re-submits.
          const existingMeeting = await prisma.meeting.findUnique({
            where: { id: lock.meetingId },
            select: {
              id: true,
              status: true,
              meetingCode: true,
              updatedAt: true,
              createdById: true,
            },
          });

          if (!existingMeeting) {
            // Orphaned lock (meeting deleted but lock row remained).
            // Clear it so subsequent requests succeed.
            await prisma.meetingActiveLock.deleteMany({ where: { meetingCode } });
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: "Active session data is inconsistent. Please try again.",
            });
          }

          // ── Stale-lock guard ─────────────────────────────────────────────
          // A lock is stale when the meeting has not progressed past the
          // pre-join states AND has not been updated within the threshold.
          // This covers the scenario where a bot-runner process died before
          // the meeting ever reached BotJoining/InMeeting.
          const isStaleEligible = (STALE_ELIGIBLE_STATUSES as readonly string[])
            .includes(existingMeeting.status);
          const ageMs = Date.now() - existingMeeting.updatedAt.getTime();
          const isStale = isStaleEligible && ageMs > STALE_LOCK_THRESHOLD_MS;

          if (isStale) {
            // Clear the orphaned lock and fall back to Path A by re-throwing
            // a non-P2002 error that will surface as an actionable message.
            // The lock delete is best-effort — if it races with a real worker
            // picking up the job, the worker holds the lock legitimately and
            // deleteMany is a no-op.
            await prisma.meetingActiveLock.deleteMany({ where: { meetingCode } });
            // Surface a CONFLICT so the frontend can prompt the user to retry,
            // which will now succeed (lock cleared).
            throw new TRPCError({
              code: "CONFLICT",
              message:
                "The previous session for this meeting appears to have stalled. " +
                "Please submit again to start a new session.",
            });
          }

          // ── Owner re-submit ──────────────────────────────────────────────
          // Check whether the calling user already has an access row for this
          // meeting BEFORE the upsert.  If they are the Owner, return a
          // distinct mode so the frontend shows the correct message (not
          // "added as watcher").
          const existingAccess = await prisma.meetingAccess.findUnique({
            where: {
              meetingId_userId: {
                meetingId: existingMeeting.id,
                userId: ctx.userId,
              },
            },
            select: { role: true },
          });

          if (existingAccess?.role === "Owner") {
            // Owner re-submitted their own active meeting — no-op, return early.
            return {
              mode: "already_owner_of_active",
              meetingId: existingMeeting.id,
              meetingCode: existingMeeting.meetingCode,
              status: existingMeeting.status,
            };
          }

          // ── Attach new subscriber ────────────────────────────────────────
          // User does not yet have access, or has Subscriber access already
          // (idempotent via upsert update: {}).
          const isNewAttachment = !existingAccess;

          await prisma.$transaction(async (tx) => {
            await tx.meetingAccess.upsert({
              where: {
                meetingId_userId: {
                  meetingId: existingMeeting.id,
                  userId: ctx.userId,
                },
              },
              create: {
                meetingId: existingMeeting.id,
                userId: ctx.userId,
                role: "Subscriber",
              },
              // Already a Subscriber — update nothing
              update: {},
            });

            // Only emit AccessAttached for a genuinely new attachment
            if (isNewAttachment) {
              await tx.meetingEvent.create({
                data: {
                  meetingId: existingMeeting.id,
                  eventType: MeetingEventType.AccessAttached,
                  payload: { userId: ctx.userId, role: "Subscriber" } as Prisma.InputJsonValue,
                },
              });
            }
          });

          return {
            mode: "attached_to_existing_run",
            meetingId: existingMeeting.id,
            meetingCode: existingMeeting.meetingCode,
            status: existingMeeting.status,
          };
        }

        // Any other error — re-throw as-is
        throw err;
      }
    }),

  // --------------------------------------------------------------------------
  // get — access-checked via MeetingAccess
  // Both Owner and Subscriber can view the detail page.
  // --------------------------------------------------------------------------

  get: protectedProcedure
    .input(z.object({ id: z.string().uuid() }))
    .query(async ({ input, ctx }) => {
      // Verify the user has an access row for this meeting
      const access = await prisma.meetingAccess.findUnique({
        where: {
          meetingId_userId: {
            meetingId: input.id,
            userId: ctx.userId,
          },
        },
      });

      if (!access) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Meeting not found" });
      }

      const meeting = await prisma.meeting.findUnique({
        where: { id: input.id },
        include: {
          botSessions: { orderBy: { createdAt: "desc" }, take: 1 },
          summary: true,
          insights: { orderBy: { type: "asc" } },
          segments: { orderBy: { startMs: "asc" } },
          // events excluded from Phase 5 — EventLog UI is deferred
        },
      });

      if (!meeting) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Meeting not found" });
      }

      // Derived fields for the detail page.
      // segmentCount: avoids client-side array traversal for action visibility.
      // hasAudio:     precomputed server-side because audioFileExists() is synchronous
      //               fs.existsSync — cheap here, would need a round-trip from client.
      // viewerRole:   caller's MeetingAccess role — drives owner-action visibility.
      const segmentCount = meeting.segments.length;
      const hasAudio =
        meeting.audioPath !== null && audioFileExists(meeting.id);
      const viewerRole = access.role;

      return {
        ...meeting,
        viewerRole,
        segmentCount,
        hasAudio,
      };
    }),

  // --------------------------------------------------------------------------
  // list — scoped to meetings the user has an access row for
  // --------------------------------------------------------------------------

  list: protectedProcedure
    .input(
      z
        .object({
          limit: z.number().min(1).max(50).default(20),
          cursor: z.string().uuid().optional(),
        })
        .optional()
        .transform((v) => v ?? { limit: 20 }),
    )
    .query(async ({ input, ctx }) => {
      // Fetch access rows for this user, ordered by most-recently-attached
      const accessRows = await prisma.meetingAccess.findMany({
        where: { userId: ctx.userId },
        orderBy: { attachedAt: "desc" },
        take: input.limit + 1,
        ...(input.cursor
          ? {
              cursor: {
                meetingId_userId: {
                  meetingId: input.cursor,
                  userId: ctx.userId,
                },
              },
              skip: 1,
            }
          : {}),
        select: {
          role: true,
          attachedAt: true,
          meeting: {
            select: {
              id: true,
              meetUrl: true,
              meetingCode: true,
              title: true,
              status: true,
              createdAt: true,
              failureReason: true,
            },
          },
        },
      });

      let nextCursor: string | undefined;
      if (accessRows.length > input.limit) {
        const next = accessRows.pop();
        nextCursor = next?.meeting.id;
      }

      const meetings = accessRows.map((row) => ({
        ...row.meeting,
        role: row.role,
        attachedAt: row.attachedAt,
      }));

      return { meetings, nextCursor };
    }),

  // --------------------------------------------------------------------------
  // reprocess — re-run transcription on an existing audio file.
  //
  // Authorization: owner-only.  The meeting owner (role = Owner in
  // MeetingAccess) can trigger a reprocess.  Subscribers cannot.
  //
  // Allowed states: Completed or Failed.  A meeting in Processing or any
  // active state is already being worked on.
  //
  // Effect: sets status → Processing, enqueues transcription job.
  //         The transcription worker deletes old segments before inserting
  //         new ones — the replay is clean and idempotent.
  // --------------------------------------------------------------------------

  reprocess: protectedProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ input, ctx }) => {
      // Verify owner access
      const access = await prisma.meetingAccess.findUnique({
        where: {
          meetingId_userId: {
            meetingId: input.id,
            userId: ctx.userId,
          },
        },
      });

      if (!access || access.role !== "Owner") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the meeting owner can reprocess transcription.",
        });
      }

      const meeting = await prisma.meeting.findUnique({
        where: { id: input.id },
        select: {
          id: true,
          status: true,
          audioPath: true,
          audioSizeBytes: true,
          meetingCode: true,
        },
      });

      if (!meeting) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Meeting not found" });
      }

      if (meeting.status !== "Completed" && meeting.status !== "Failed") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Cannot reprocess a meeting with status "${meeting.status}". ` +
            `Only Completed or Failed meetings can be reprocessed.`,
        });
      }

      if (!meeting.audioPath || !audioFileExists(meeting.id)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "No audio file found for this meeting. Reprocess is not possible.",
        });
      }

      // Set status back to Processing and re-acquire the active lock so
      // no duplicate bot runs are launched for the same meeting code.
      await prisma.$transaction(async (tx) => {
        await tx.meeting.update({
          where: { id: meeting.id },
          data: { status: "Processing", failureReason: null, endedAt: null },
        });

        // Re-insert active lock (idempotent — ignore if already exists)
        await tx.meetingActiveLock.upsert({
          where: { meetingCode: meeting.meetingCode },
          create: { meetingCode: meeting.meetingCode, meetingId: meeting.id },
          update: {},  // already held — leave it
        });

        await tx.meetingEvent.create({
          data: {
            meetingId: meeting.id,
            eventType: MeetingEventType.TranscriptionQueued,
            payload: { trigger: "reprocess", userId: ctx.userId } as Prisma.InputJsonValue,
          },
        });
      });

      await getTranscriptionQueue().add("transcribe", { meetingId: meeting.id });

      return { meetingId: meeting.id, status: "Processing" };
    }),

  // --------------------------------------------------------------------------
  // reanalyze — re-run analysis on existing transcript segments.
  //
  // Authorization: owner-only (role = Owner in MeetingAccess).
  // Allowed states: Completed or Failed.
  // Precondition: TranscriptSegments must exist.
  //
  // Emits AnalysisQueued (not AnalysisStarted — that is the worker's event).
  // --------------------------------------------------------------------------

  reanalyze: protectedProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ input, ctx }) => {
      // Verify owner access
      const access = await prisma.meetingAccess.findUnique({
        where: {
          meetingId_userId: {
            meetingId: input.id,
            userId: ctx.userId,
          },
        },
      });

      if (!access || access.role !== "Owner") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the meeting owner can reanalyze.",
        });
      }

      const meeting = await prisma.meeting.findUnique({
        where: { id: input.id },
        select: {
          id: true,
          status: true,
          meetingCode: true,
        },
      });

      if (!meeting) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Meeting not found" });
      }

      if (meeting.status !== "Completed" && meeting.status !== "Failed") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            `Cannot reanalyze a meeting with status "${meeting.status}". ` +
            `Only Completed or Failed meetings can be reanalyzed.`,
        });
      }

      // Verify transcript segments exist
      const segmentCount = await prisma.transcriptSegment.count({
        where: { meetingId: meeting.id },
      });

      if (segmentCount === 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "No transcript segments found for this meeting. " +
            "Run reprocess to re-transcribe the audio before reanalyzing.",
        });
      }

      // Set Processing, re-acquire lock, emit AnalysisQueued
      await prisma.$transaction(async (tx) => {
        await tx.meeting.update({
          where: { id: meeting.id },
          data: { status: "Processing", failureReason: null, endedAt: null },
        });

        await tx.meetingActiveLock.upsert({
          where: { meetingCode: meeting.meetingCode },
          create: { meetingCode: meeting.meetingCode, meetingId: meeting.id },
          update: {},
        });

        await tx.meetingEvent.create({
          data: {
            meetingId: meeting.id,
            eventType: MeetingEventType.AnalysisQueued,
            payload: {
              trigger: "reanalyze",
              userId: ctx.userId,
              segmentCount,
            } as Prisma.InputJsonValue,
          },
        });
      });

      await getAnalysisQueue().add("analyze", { meetingId: meeting.id });

      return { meetingId: meeting.id, status: "Processing" };
    }),
});
