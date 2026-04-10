/**
 * Controlled MeetingEvent taxonomy.
 *
 * All event types used in the system MUST be defined here.
 * Do not use ad-hoc strings for MeetingEvent.eventType.
 *
 * This is the minimum viable observability set for MVP.
 * New events should be added only when a phase needs them.
 *
 * Groups:
 *   job.*    — meeting job lifecycle (Phase 1)
 *   bot.*    — bot session lifecycle (Phase 2)
 *   pipeline.* — transcription + analysis lifecycle (Phase 3-4)
 */

export const MeetingEventType = {
  // Job lifecycle — needed from Phase 1 for basic meeting tracking
  JobCreated: "job.created",
  JobFailed: "job.failed",
  JobCompleted: "job.completed",

  // Access lifecycle — multi-user attachment
  AccessAttached: "access.attached",

  // Bot lifecycle — needed from Phase 2 for join flow observability
  BotJoinAttempted: "bot.join_attempted",
  BotAdmitted: "bot.admitted",
  BotDisconnected: "bot.disconnected",
  BotFailed: "bot.failed",

  // Pipeline lifecycle — needed from Phase 3-4 for processing observability
  //
  // Naming convention (consistent across both phases):
  //   *Queued   — emitted by an API procedure when a human explicitly triggers
  //               a pipeline stage (reprocess, reanalyze).  NOT emitted on the
  //               automatic post-bot / post-transcription path.
  //   *Started  — emitted by the worker at the beginning of its job handler.
  //   *Completed — emitted by the worker on success.
  //   *Failed   — emitted by the worker on unrecoverable failure.
  //
  // TranscriptionQueued: emitted by reprocess API procedure.
  TranscriptionQueued: "pipeline.transcription_queued",
  // TranscriptionStarted: emitted by transcription worker at job start.
  TranscriptionStarted: "pipeline.transcription_started",
  TranscriptionCompleted: "pipeline.transcription_completed",
  TranscriptionFailed: "pipeline.transcription_failed",
  // AnalysisQueued: emitted by reanalyze API procedure.
  AnalysisQueued: "pipeline.analysis_queued",
  // AnalysisStarted: emitted by analysis worker at job start.
  AnalysisStarted: "pipeline.analysis_started",
  AnalysisCompleted: "pipeline.analysis_completed",
  AnalysisFailed: "pipeline.analysis_failed",
} as const;

export type MeetingEventTypeValue =
  (typeof MeetingEventType)[keyof typeof MeetingEventType];
