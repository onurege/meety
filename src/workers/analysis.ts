/**
 * Analysis Worker — Phase 4
 *
 * Consumes jobs from the ANALYSIS queue.
 * Triggered automatically by the transcription worker after segments are
 * persisted, or manually via the meeting.reanalyze tRPC procedure.
 *
 * Lifecycle:
 *   1. Load meeting, verify status = Processing
 *   2. Load TranscriptSegments, verify count > 0
 *   3. Build prompt text, verify char count ≤ MAX_PROMPT_CHARS
 *   4. Emit pipeline.analysis_started
 *   5. Call Claude API (single structured JSON call)
 *   6. Parse response, validate with Zod
 *   7. In $transaction:
 *      a. Upsert MeetingSummary
 *      b. Delete + insert MeetingInsights
 *      c. updateMeetingStatus → Completed (releases MeetingActiveLock)
 *   8. Emit pipeline.analysis_completed
 *   On any failure:
 *      Emit pipeline.analysis_failed, updateMeetingStatus → Failed
 *
 * Retry behaviour:
 *   - 3 attempts, exponential backoff 15 s / 30 s / 60 s (set in queues.ts)
 *   - UnrecoverableError for no_transcript, transcript_too_large (won't improve on retry)
 *   - All other errors (Claude 5xx, parse failure, DB error) are retryable
 *   - Delete-before-insert on insights makes retries idempotent
 *
 * Status semantics:
 *   This worker owns the Completed transition.
 *   Transcription worker leaves the meeting in Processing.
 *   MeetingActiveLock is released here atomically with the status update.
 */

import { Worker, Job, UnrecoverableError } from "bullmq";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";
import { MeetingEventType } from "@/lib/meeting-events";
import { QUEUE_NAMES } from "./queues";
import { createChildLogger } from "@/lib/logger";
import { Prisma } from "@/generated/prisma/client";

const log = createChildLogger({ service: "analysis-worker" });

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

// Hard cap: if the assembled transcript text exceeds this many characters,
// fail immediately rather than risk a malformed or truncated LLM response.
// At ~4 chars/token, 150k chars ≈ 37,500 tokens — well within Claude's
// 200k-token context. A 10-min meeting produces ~9,000 chars.
const MAX_PROMPT_CHARS = 150_000;

// Model used for analysis. Override via ANALYSIS_MODEL env var.
const ANALYSIS_MODEL =
  process.env.ANALYSIS_MODEL || "claude-3-5-sonnet-20241022";

// ---------------------------------------------------------------------------
// Zod schema for Claude's JSON response
// ---------------------------------------------------------------------------

const InsightItemSchema = z.object({
  text: z.string().min(1),
  ownerName: z.string().nullable().optional(),
  dueDateText: z.string().nullable().optional(),
  sourceSegmentIds: z.array(z.string()).min(1),
});

const RiskItemSchema = z.object({
  text: z.string().min(1),
  sourceSegmentIds: z.array(z.string()).min(1),
});

const AnalysisResponseSchema = z.object({
  generalSummary: z.string().min(1),
  shortSummary: z.string().min(1),
  decisions: z.array(InsightItemSchema),
  actions: z.array(InsightItemSchema),
  risks: z.array(RiskItemSchema),
  followUps: z.array(InsightItemSchema),
});

type AnalysisResponse = z.infer<typeof AnalysisResponseSchema>;

// ---------------------------------------------------------------------------
// Job payload
// ---------------------------------------------------------------------------

interface AnalysisJobData {
  meetingId: string;
}

// ---------------------------------------------------------------------------
// Main job handler
// ---------------------------------------------------------------------------

async function processAnalysisJob(job: Job<AnalysisJobData>): Promise<void> {
  const { meetingId } = job.data;
  const mlog = log.child({ meetingId, jobId: job.id, attempt: job.attemptsMade + 1 });

  mlog.info("Analysis job started");

  // ── 1. Load meeting ────────────────────────────────────────────────────────

  const meeting = await prisma.meeting.findUnique({
    where: { id: meetingId },
    select: { id: true, status: true, meetingCode: true },
  });

  if (!meeting) {
    throw new UnrecoverableError(`Meeting ${meetingId} not found. Skipping.`);
  }

  if (meeting.status !== "Processing") {
    mlog.warn({ status: meeting.status }, "Meeting not in Processing state. Skipping.");
    throw new UnrecoverableError(
      `Meeting ${meetingId} has status ${meeting.status}, expected Processing.`,
    );
  }

  // ── 2. Load transcript segments ────────────────────────────────────────────

  const segments = await prisma.transcriptSegment.findMany({
    where: { meetingId },
    orderBy: { startMs: "asc" },
    select: { id: true, speakerLabel: true, speakerName: true, text: true, startMs: true },
  });

  if (segments.length === 0) {
    const reason = "no_transcript: No transcript segments found for this meeting";
    mlog.error(reason);
    await setFailed(meetingId, reason, mlog);
    await emitEvent(meetingId, MeetingEventType.AnalysisFailed, {
      reason: "no_transcript",
    });
    throw new UnrecoverableError(reason);
  }

  // ── 3. Build prompt, check size ────────────────────────────────────────────

  const transcriptText = buildTranscriptText(segments);
  const totalPromptChars = transcriptText.length + 2000; // ~2000 for prompt framing

  if (totalPromptChars > MAX_PROMPT_CHARS) {
    const reason =
      `transcript_too_large: Assembled transcript is ${transcriptText.length} chars ` +
      `(limit ${MAX_PROMPT_CHARS}). ` +
      `Reduce meeting duration or increase MAX_PROMPT_CHARS.`;
    mlog.error({ transcriptChars: transcriptText.length }, reason);
    await setFailed(meetingId, reason, mlog);
    await emitEvent(meetingId, MeetingEventType.AnalysisFailed, {
      reason: "transcript_too_large",
      transcriptChars: transcriptText.length,
      limitChars: MAX_PROMPT_CHARS,
    });
    throw new UnrecoverableError(reason);
  }

  // Build a set of valid segment IDs for this meeting — used later to filter
  // Claude's sourceSegmentIds before persisting (Claude may hallucinate IDs).
  const validSegmentIds = new Set(segments.map((s) => s.id));

  mlog.info(
    { segmentCount: segments.length, transcriptChars: transcriptText.length, model: ANALYSIS_MODEL },
    "Transcript loaded, calling analysis API",
  );

  // ── 4. Emit AnalysisStarted ────────────────────────────────────────────────

  await emitEvent(meetingId, MeetingEventType.AnalysisStarted, {
    model: ANALYSIS_MODEL,
    segmentCount: segments.length,
    transcriptChars: transcriptText.length,
  });

  // ── 5. Call Claude ─────────────────────────────────────────────────────────

  let analysisResult: AnalysisResponse;
  try {
    analysisResult = await callClaude(transcriptText, mlog);
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : String(err);
    // Normalize to code: message format.  rawMessage from callClaude already
    // has a code prefix (e.g. "anthropic_api_key_not_configured: ...",
    // "claude_invalid_json: ...").  If it doesn't, wrap it.
    const reason = rawMessage.includes(": ")
      ? rawMessage
      : `claude_error: ${rawMessage}`;
    mlog.error({ reason }, "Claude API call failed");
    await setFailed(meetingId, reason, mlog);
    await emitEvent(meetingId, MeetingEventType.AnalysisFailed, {
      reason: "claude_error",
      message: reason,
      attempt: job.attemptsMade + 1,
    });
    // Re-throw for BullMQ retry (transient API errors may succeed on retry)
    throw err;
  }

  // ── 6-7. Persist results and set Completed ─────────────────────────────────

  await prisma.$transaction(async (tx) => {
    // 7a. Upsert MeetingSummary (one-to-one with Meeting)
    await tx.meetingSummary.upsert({
      where: { meetingId },
      create: {
        meetingId,
        generalSummary: analysisResult.generalSummary,
        shortSummary: analysisResult.shortSummary,
        generatedAt: new Date(),
        analysisModel: ANALYSIS_MODEL,
      },
      update: {
        generalSummary: analysisResult.generalSummary,
        shortSummary: analysisResult.shortSummary,
        generatedAt: new Date(),
        analysisModel: ANALYSIS_MODEL,
      },
    });

    // 7b. Delete all existing insights, then bulk-insert the new set.
    //     Insights are a fully-regenerated list — no stable per-item identity.
    await tx.meetingInsight.deleteMany({ where: { meetingId } });

    const insightRows = buildInsightRows(meetingId, analysisResult, validSegmentIds, mlog);
    if (insightRows.length > 0) {
      await tx.meetingInsight.createMany({ data: insightRows });
    }

    // 7c. Set Completed and release the MeetingActiveLock atomically.
    const updated = await tx.meeting.update({
      where: { id: meetingId },
      data: { status: "Completed", endedAt: new Date() },
      select: { meetingCode: true },
    });

    await tx.meetingActiveLock.deleteMany({
      where: { meetingCode: updated.meetingCode },
    });
  });

  const insightCount = buildInsightRows(meetingId, analysisResult, validSegmentIds, mlog).length;
  mlog.info({ insightCount }, "Analysis results persisted, meeting Completed");

  // ── 8. Emit AnalysisCompleted ──────────────────────────────────────────────

  await emitEvent(meetingId, MeetingEventType.AnalysisCompleted, {
    model: ANALYSIS_MODEL,
    insightCount,
    segmentCount: segments.length,
  });

  mlog.info("Analysis job completed successfully");
}

// ---------------------------------------------------------------------------
// Claude API call
// ---------------------------------------------------------------------------

async function callClaude(
  transcriptText: string,
  mlog: ReturnType<typeof createChildLogger>,
): Promise<AnalysisResponse> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      "anthropic_api_key_not_configured: ANTHROPIC_API_KEY environment variable is not set",
    );
  }

  // Lazy import to avoid loading the SDK in Next.js build/edge contexts
  const Anthropic = (await import("@anthropic-ai/sdk")).default;
  const client = new Anthropic({ apiKey });

  const prompt = buildPrompt(transcriptText);

  mlog.debug({ promptLength: prompt.length }, "Sending prompt to Claude");

  const message = await client.messages.create({
    model: ANALYSIS_MODEL,
    max_tokens: 4096,
    messages: [{ role: "user", content: prompt }],
  });

  // Extract text content from response
  const content = message.content[0];
  if (!content || content.type !== "text") {
    throw new Error("claude_unexpected_response: response has no text content block");
  }

  const rawText = content.text.trim();

  // Strip markdown code fences if Claude wraps the JSON (common behaviour)
  const jsonText = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  // Parse and validate
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error(
      `claude_invalid_json: response is not valid JSON. First 200 chars: ${jsonText.slice(0, 200)}`,
    );
  }

  const validated = AnalysisResponseSchema.safeParse(parsed);
  if (!validated.success) {
    throw new Error(
      `claude_schema_mismatch: response did not match expected schema. ` +
      `Errors: ${JSON.stringify(validated.error.flatten().fieldErrors)}`,
    );
  }

  return validated.data;
}

// ---------------------------------------------------------------------------
// Prompt construction
// ---------------------------------------------------------------------------

function buildPrompt(transcriptText: string): string {
  return `Aşağıdaki bir toplantı transkriptini analiz et ve verilen JSON şemasına göre yapılandırılmış çıktı üret.

TRANSKRIPT:
${transcriptText}

Aşağıdaki JSON'u ve YALNIZCA bu JSON'u çıktı olarak ver. Başka hiçbir metin, açıklama veya markdown formatı ekleme.

{
  "generalSummary": "<toplantının genel özeti, Türkçe, birkaç cümle>",
  "shortSummary": "<1-2 cümlelik kısa özet, Türkçe>",
  "decisions": [
    {
      "text": "<alınan karar, Türkçe>",
      "ownerName": "<karar sahibinin adı veya null>",
      "dueDateText": "<tarih ifadesi veya null>",
      "sourceSegmentIds": ["<transkript satır kimliği>"]
    }
  ],
  "actions": [
    {
      "text": "<aksiyon maddesi, Türkçe>",
      "ownerName": "<aksiyon sahibinin adı veya null>",
      "dueDateText": "<tarih ifadesi veya null>",
      "sourceSegmentIds": ["<transkript satır kimliği>"]
    }
  ],
  "risks": [
    {
      "text": "<tespit edilen risk, Türkçe>",
      "sourceSegmentIds": ["<transkript satır kimliği>"]
    }
  ],
  "followUps": [
    {
      "text": "<takip edilecek madde, Türkçe>",
      "ownerName": "<takip sahibinin adı veya null>",
      "dueDateText": "<tarih ifadesi veya null>",
      "sourceSegmentIds": ["<transkript satır kimliği>"]
    }
  ]
}

Kurallar:
- Tüm metin alanları Türkçe olmalıdır.
- sourceSegmentIds, her madde için transkriptteki ilgili satır kimliklerini içermelidir.
- Eğer bir kategoride hiç madde yoksa boş dizi ([]) kullan.
- ownerName ve dueDateText: transkriptte açıkça belirtilmemişse null kullan.
- JSON dışında hiçbir şey yazma.`;
}

// ---------------------------------------------------------------------------
// Transcript text builder
// Produces numbered lines with segment IDs so Claude can reference them.
// Format: [N] (id: <segmentId>) <speakerLabel>: "<text>"
// ---------------------------------------------------------------------------

function buildTranscriptText(
  segments: Array<{
    id: string;
    speakerLabel: string;
    speakerName: string | null;
    text: string;
    startMs: number;
  }>,
): string {
  return segments
    .map((seg, i) => {
      const speaker = seg.speakerName || seg.speakerLabel;
      return `[${i + 1}] (id: ${seg.id}) ${speaker}: "${seg.text}"`;
    })
    .join("\n");
}

// ---------------------------------------------------------------------------
// Insight row builder
//
// sourceSegmentIds filtering:
//   Claude may return UUIDs that do not correspond to any TranscriptSegment
//   for this meeting (hallucination or off-by-one in the prompt).
//   We filter each item's sourceSegmentIds to the intersection with the set
//   of IDs that actually exist in the DB for this meeting.
//   - If at least one valid ID remains: keep the item with the filtered list.
//   - If zero valid IDs remain: keep the item with an empty list ([]).
//     The insight text is still correct — only the source link is missing.
//     A warning is logged so the issue is visible in operator logs.
//   We never drop the item itself — the analysis output is still valuable.
// ---------------------------------------------------------------------------

type InsightRow = {
  meetingId: string;
  type: "Decision" | "Action" | "Risk" | "FollowUp";
  text: string;
  ownerName: string | null;
  dueDateText: string | null;
  sourceSegmentIds: string[];
  confidence: null;
};

function filterSourceIds(
  raw: string[],
  validIds: Set<string>,
  context: { meetingId: string; type: string; text: string },
  mlog: ReturnType<typeof createChildLogger>,
): string[] {
  const filtered = raw.filter((id) => validIds.has(id));
  const removed = raw.length - filtered.length;
  if (removed > 0) {
    mlog.warn(
      {
        meetingId: context.meetingId,
        insightType: context.type,
        insightTextPreview: context.text.slice(0, 80),
        removedCount: removed,
        totalRaw: raw.length,
        validRemaining: filtered.length,
      },
      "sourceSegmentIds contained invalid IDs from analysis — filtered out",
    );
  }
  return filtered;
}

function buildInsightRows(
  meetingId: string,
  result: AnalysisResponse,
  validSegmentIds: Set<string>,
  mlog: ReturnType<typeof createChildLogger>,
): InsightRow[] {
  const rows: InsightRow[] = [];

  for (const d of result.decisions) {
    rows.push({
      meetingId,
      type: "Decision",
      text: d.text,
      ownerName: d.ownerName ?? null,
      dueDateText: d.dueDateText ?? null,
      sourceSegmentIds: filterSourceIds(
        d.sourceSegmentIds, validSegmentIds,
        { meetingId, type: "Decision", text: d.text }, mlog,
      ),
      confidence: null,
    });
  }
  for (const a of result.actions) {
    rows.push({
      meetingId,
      type: "Action",
      text: a.text,
      ownerName: a.ownerName ?? null,
      dueDateText: a.dueDateText ?? null,
      sourceSegmentIds: filterSourceIds(
        a.sourceSegmentIds, validSegmentIds,
        { meetingId, type: "Action", text: a.text }, mlog,
      ),
      confidence: null,
    });
  }
  for (const r of result.risks) {
    rows.push({
      meetingId,
      type: "Risk",
      text: r.text,
      ownerName: null,
      dueDateText: null,
      sourceSegmentIds: filterSourceIds(
        r.sourceSegmentIds, validSegmentIds,
        { meetingId, type: "Risk", text: r.text }, mlog,
      ),
      confidence: null,
    });
  }
  for (const f of result.followUps) {
    rows.push({
      meetingId,
      type: "FollowUp",
      text: f.text,
      ownerName: f.ownerName ?? null,
      dueDateText: f.dueDateText ?? null,
      sourceSegmentIds: filterSourceIds(
        f.sourceSegmentIds, validSegmentIds,
        { meetingId, type: "FollowUp", text: f.text }, mlog,
      ),
      confidence: null,
    });
  }

  return rows;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function setFailed(
  meetingId: string,
  reason: string,
  mlog: ReturnType<typeof createChildLogger>,
): Promise<void> {
  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.meeting.update({
        where: { id: meetingId },
        data: { status: "Failed", failureReason: reason, endedAt: new Date() },
        select: { meetingCode: true },
      });
      await tx.meetingActiveLock.deleteMany({
        where: { meetingCode: updated.meetingCode },
      });
    });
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

export const analysisWorker = new Worker<AnalysisJobData>(
  QUEUE_NAMES.ANALYSIS,
  processAnalysisJob,
  {
    connection: getRedis(),
    concurrency: 2,
  },
);

analysisWorker.on("completed", (job) => {
  log.info({ jobId: job?.id }, "Analysis worker job completed");
});

analysisWorker.on("failed", (job, err) => {
  log.error(
    { jobId: job?.id, err: err.message },
    "Analysis worker job failed",
  );
});
