/**
 * Failure reason utilities — Phase 5 / hardened in Phase 6
 *
 * All Meeting.failureReason values follow "code: Human message" format
 * (normalized in the hardening pass).  This module parses them and maps
 * codes to user-facing copy.
 *
 * Sanitization layers:
 *   1. Primary:   bot-runner sanitizes before writing to the DB column.
 *   2. Secondary: sanitizeDisplayMessage cleans values at the display boundary,
 *                 guarding against any pre-sanitization data already in the DB.
 */

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

export interface ParsedFailureReason {
  code: string;
  message: string;
}

/**
 * Splits "code: Human message" into { code, message }.
 * If the value does not contain ": ", treats the whole string as the message
 * with code "unknown".
 */
export function parseFailureReason(raw: string | null | undefined): ParsedFailureReason {
  if (!raw) return { code: "unknown", message: "An unknown error occurred." };
  const colonIdx = raw.indexOf(": ");
  if (colonIdx === -1) return { code: "unknown", message: raw };
  return {
    code: raw.slice(0, colonIdx),
    message: raw.slice(colonIdx + 2),
  };
}

// ---------------------------------------------------------------------------
// User-facing copy
// ---------------------------------------------------------------------------

export interface FailureCopy {
  headline: string;
  detail: string;
}

const FAILURE_COPY: Record<string, FailureCopy> = {
  bot_not_admitted: {
    headline: "The bot was not admitted",
    detail:
      "The meeting host did not admit the bot. Try resubmitting the meeting when the host is available.",
  },
  bot_join_failed: {
    headline: "The bot failed to join",
    detail:
      "The bot encountered a technical issue while joining. Try resubmitting the meeting.",
  },
  bot_error: {
    headline: "The bot encountered an error",
    detail: "An unexpected error occurred during the bot session.",
  },
  no_audio_captured: {
    headline: "No audio was captured",
    detail:
      "The bot joined the meeting but did not capture any audio. Try resubmitting the meeting.",
  },
  audio_file_missing: {
    headline: "The recording was not saved",
    detail:
      "The audio recording was lost before transcription could begin. Resubmit the meeting to try again.",
  },
  audio_too_large: {
    headline: "Recording too long to process",
    detail:
      "This meeting exceeded the audio processing limit (~10 minutes). No immediate action is available.",
  },
  audio_unreadable: {
    headline: "The recording could not be read",
    detail:
      "The audio file is corrupt or unreadable. Resubmit the meeting to capture a fresh recording.",
  },
  no_transcript: {
    headline: "Transcription produced no text",
    detail:
      "The speech-to-text service returned an empty transcript. The owner can reprocess to try again.",
  },
  transcript_too_large: {
    headline: "Transcript too long to analyze",
    detail:
      "This meeting's transcript exceeded the analysis limit. No immediate action is available.",
  },
  claude_error: {
    headline: "Analysis service error",
    detail:
      "The AI analysis service returned an error. The owner can reanalyze to try again.",
  },
  anthropic_api_key_not_configured: {
    headline: "Analysis service not configured",
    detail:
      "The AI analysis service is not configured. Contact your system administrator, then reanalyze.",
  },
  unknown: {
    headline: "Meeting failed",
    detail: "An unexpected error occurred.",
  },
};

export function getFailureCopy(code: string): FailureCopy {
  return FAILURE_COPY[code] ?? FAILURE_COPY.unknown;
}

// ---------------------------------------------------------------------------
// Recovery hint
// Determines which action (if any) makes sense for a given failure.
// The UI shows buttons based on hasAudio / segmentCount (ground truth),
// but this hint drives the suggestion text in the failure panel.
// ---------------------------------------------------------------------------

export type RecoveryHint =
  | "reprocess"     // Re-run transcription — audio exists, try again
  | "reanalyze"     // Re-run analysis — segments exist, try again
  | "resubmit"      // Start a new meeting session entirely
  | "none";         // No meaningful action available (infra cap hit)

// ---------------------------------------------------------------------------
// Display sanitization (secondary guard)
// Applied at render time to the raw message portion of failureReason.
// Handles values stored before the primary (backend) sanitization was deployed.
// ---------------------------------------------------------------------------

/**
 * Sanitizes a failure message for safe display.
 * Does NOT alter the code prefix — only the message portion after ": ".
 *
 * Rules:
 *   1. Truncate to 300 chars — prevent large blobs in the UI
 *   2. Redact filesystem paths — belt-and-braces after backend sanitization
 */
export function sanitizeDisplayMessage(msg: string): string {
  return msg
    .slice(0, 300)
    .replace(/\/(?:Users|home|root|var|tmp|app|opt)[^\s,;'"()]*/g, "[path]");
}

export function getRecoveryHint(
  code: string,
  hasAudio: boolean,
  segmentCount: number,
): RecoveryHint {
  switch (code) {
    // Analysis failures where segments exist
    case "claude_error":
    case "anthropic_api_key_not_configured":
      return segmentCount > 0 ? "reanalyze" : "resubmit";

    // Transcription failure where audio exists but segments don't
    case "no_transcript":
      return hasAudio ? "reprocess" : "resubmit";

    // Unhandled bot crash — try reprocess if audio was written
    case "bot_error":
      return hasAudio ? "reprocess" : "resubmit";

    // Hard caps — no action available
    case "audio_too_large":
    case "transcript_too_large":
      return "none";

    // Everything else: no audio, no segments — resubmit
    default:
      return "resubmit";
  }
}
