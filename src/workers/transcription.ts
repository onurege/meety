/**
 * Transcription Worker — Phase 3 / updated for Phase 4
 *
 * Consumes jobs from the TRANSCRIPTION queue.
 * Each job carries only a meetingId; all audio metadata is read from the DB.
 *
 * Lifecycle:
 *   1. Load meeting, verify status = Processing
 *   2. Verify audio file exists on disk and read metadata
 *   3. Emit pipeline.transcription_started
 *   4. Call GoogleSTTProvider.transcribe()
 *   5a. On success: delete old segments, bulk-insert new ones,
 *       emit transcription_completed, enqueue analysis job
 *       (does NOT set Completed — analysis worker owns that transition)
 *   5b. On failure: emit transcription_failed, set status → Failed
 *
 * Retry behaviour (BullMQ):
 *   - 3 attempts, exponential backoff starting at 10 s
 *   - The delete-before-insert in step 5a makes retries safe
 *   - audio_too_large and audio_unreadable errors are non-retryable
 *
 * Status semantics (Phase 4):
 *   Processing stays held throughout transcription AND analysis.
 *   The analysis worker sets Completed (or Failed) and releases the lock.
 */

import { Worker, Job, UnrecoverableError } from "bullmq";
import { prisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";
import { MeetingEventType } from "@/lib/meeting-events";
import { QUEUE_NAMES, getAnalysisQueue } from "./queues";
import { createChildLogger } from "@/lib/logger";
import { GoogleSTTProvider } from "@/stt/providers/google";
import { STTError } from "@/stt/interface";
import { getAudioPath, audioFileExists, getAudioFileSizeBytes } from "@/lib/audio-storage";
import { Prisma } from "@/generated/prisma/client";

const log = createChildLogger({ service: "transcription-worker" });

// MIME type used for Google STT config routing
const WEBM_OPUS_MIME = "audio/webm;codecs=opus";

// Phase 3: single provider instance.  Phase 4+: inject via factory if needed.
const sttProvider = new GoogleSTTProvider();

// ---------------------------------------------------------------------------
// Job payload
// ---------------------------------------------------------------------------

interface TranscriptionJobData {
  meetingId: string;
}

// ---------------------------------------------------------------------------
// Main job handler
// ---------------------------------------------------------------------------

async function processTranscriptionJob(
  job: Job<TranscriptionJobData>,
): Promise<void> {
  const { meetingId } = job.data;
  const mlog = log.child({ meetingId, jobId: job.id });

  mlog.info("Transcription job started");

  // ── 1. Load meeting ───────────────────────────────────────────────────────

  const meeting = await prisma.meeting.findUnique({
    where: { id: meetingId },
    select: {
      id: true,
      status: true,
      audioPath: true,
      audioSizeBytes: true,
      audioDurationMs: true,
      audioMimeType: true,
      meetingCode: true,
    },
  });

  if (!meeting) {
    // Meeting was deleted — nothing to do, do not retry
    throw new UnrecoverableError(`Meeting ${meetingId} not found. Skipping.`);
  }

  if (meeting.status !== "Processing") {
    // Status changed underneath us (e.g. manual intervention, duplicate job)
    mlog.warn({ status: meeting.status }, "Meeting is not in Processing state. Skipping.");
    throw new UnrecoverableError(
      `Meeting ${meetingId} has status ${meeting.status}, expected Processing.`,
    );
  }

  // ── 2. Verify audio ───────────────────────────────────────────────────────

  const audioPath = meeting.audioPath ?? getAudioPath(meetingId);

  if (!audioFileExists(meetingId) || !meeting.audioPath) {
    const reason = "audio_file_missing: No audio file found for this meeting";
    mlog.error({ audioPath }, reason);
    await setFailed(meetingId, reason, mlog);
    await emitEvent(meetingId, MeetingEventType.TranscriptionFailed, {
      reason: "audio_file_missing",
      audioPath,
    });
    // Non-retryable — file won't appear on retry
    throw new UnrecoverableError(reason);
  }

  const sizeBytes =
    meeting.audioSizeBytes ?? getAudioFileSizeBytes(meetingId) ?? 0;

  const durationMs = meeting.audioDurationMs ?? 0;
  const mimeType = meeting.audioMimeType ?? WEBM_OPUS_MIME;

  mlog.info(
    { audioPath, sizeBytes, durationMs, mimeType },
    "Audio artifact verified",
  );

  // ── 3. Emit started ────────────────────────────────────────────────────────

  await emitEvent(meetingId, MeetingEventType.TranscriptionStarted, {
    provider: sttProvider.name,
    audioPath,
    sizeBytes,
    durationMs,
  });

  // ── 4. Transcribe ─────────────────────────────────────────────────────────

  let segments;
  try {
    segments = await sttProvider.transcribe(
      { filePath: audioPath, mimeType, sizeBytes, durationMs },
      { language: "tr-TR", enableDiarization: false },
    );
    mlog.info({ segmentCount: segments.length }, "STT completed");
  } catch (err) {
    if (err instanceof STTError) {
      mlog.error({ code: err.code, message: err.message }, "STT provider error");
      // err.message from STTError already carries the normalized "code: message" format
      // (e.g. "audio_too_large: Audio file is 12.3 MB..."). Use it directly.
      await setFailed(meetingId, err.message, mlog);
      await emitEvent(meetingId, MeetingEventType.TranscriptionFailed, {
        provider: sttProvider.name,
        code: err.code,
        message: err.message,
      });

      // audio_too_large and audio_unreadable cannot be fixed by retrying
      if (err.code === "audio_too_large" || err.code === "audio_unreadable") {
        throw new UnrecoverableError(err.message);
      }

      // provider_error, provider_timeout, empty_result: re-throw for BullMQ retry
      throw err;
    }
    // Unexpected error — re-throw for retry
    throw err;
  }

  // ── 5a. Persist segments ──────────────────────────────────────────────────
  // Delete-before-insert makes this idempotent: if the worker is retried
  // after a partial write, the previous partial result is discarded cleanly.

  await prisma.$transaction(async (tx) => {
    // Delete any segments from a previous attempt or reprocess run
    await tx.transcriptSegment.deleteMany({ where: { meetingId } });

    // Bulk-create all new segments
    await tx.transcriptSegment.createMany({
      data: segments.map((seg) => ({
        meetingId,
        speakerLabel: seg.speakerLabel,
        speakerName: seg.speakerName ?? null,
        text: seg.text,
        startMs: seg.startMs,
        endMs: seg.endMs,
        confidence: seg.confidence ?? null,
      })),
    });
  });

  mlog.info({ segmentCount: segments.length }, "Transcript segments persisted");

  // ── 5b. Hand off to analysis ──────────────────────────────────────────────
  // Transcription does NOT set Completed — the analysis worker owns that.
  // The MeetingActiveLock stays held until analysis finishes.

  await emitEvent(meetingId, MeetingEventType.TranscriptionCompleted, {
    provider: sttProvider.name,
    segmentCount: segments.length,
  });

  await getAnalysisQueue().add("analyze", { meetingId });
  mlog.info("Analysis job enqueued — transcription job complete");
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function updateMeetingStatus(
  meetingId: string,
  status: "Completed" | "Failed",
  failureReason?: string,
): Promise<void> {
  const isTerminal = true; // both Completed and Failed are terminal here

  await prisma.$transaction(async (tx) => {
    const meeting = await tx.meeting.update({
      where: { id: meetingId },
      data: {
        status,
        ...(failureReason ? { failureReason } : {}),
        ...(isTerminal ? { endedAt: new Date() } : {}),
      },
      select: { meetingCode: true },
    });

    // Release the active lock so the meeting code becomes available again
    await tx.meetingActiveLock.deleteMany({
      where: { meetingCode: meeting.meetingCode },
    });
  });
}

async function setFailed(
  meetingId: string,
  reason: string,
  mlog: ReturnType<typeof createChildLogger>,
): Promise<void> {
  try {
    await updateMeetingStatus(meetingId, "Failed", reason);
  } catch (dbErr) {
    mlog.error({ dbErr }, "Failed to write Failed status to DB (non-fatal for retry logic)");
  }
}

async function emitEvent(
  meetingId: string,
  eventType: string,
  payload?: Prisma.InputJsonValue,
): Promise<void> {
  await prisma.meetingEvent.create({
    data: {
      meetingId,
      eventType,
      ...(payload !== undefined ? { payload } : {}),
    },
  });
}

// ---------------------------------------------------------------------------
// BullMQ worker registration
// ---------------------------------------------------------------------------

export const transcriptionWorker = new Worker<TranscriptionJobData>(
  QUEUE_NAMES.TRANSCRIPTION,
  processTranscriptionJob,
  {
    connection: getRedis(),
    concurrency: 2, // Two concurrent transcription jobs — STT is network-bound
  },
);

transcriptionWorker.on("completed", (job) => {
  log.info({ jobId: job?.id }, "Transcription worker job completed");
});

transcriptionWorker.on("failed", (job, err) => {
  log.error(
    { jobId: job?.id, err: err.message },
    "Transcription worker job failed",
  );
});
