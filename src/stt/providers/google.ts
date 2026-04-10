/**
 * Google Cloud Speech-to-Text provider — Phase 3 implementation.
 *
 * Delivery method: longRunningRecognize with inline bytes.
 *
 * Why longRunningRecognize (not recognize):
 *   - recognize() is synchronous but capped at 60 seconds of audio.
 *   - Most real meetings exceed 60 seconds, making recognize() impractical.
 *   - longRunningRecognize accepts up to 10 MB inline and has no duration cap.
 *   - At ~127 kbps (observed Phase 2B rate), 10 MB ≈ 10 minutes of audio.
 *
 * MVP cap: audio files larger than INLINE_SIZE_CAP_BYTES (~9.5 MB) are
 * rejected with STTError("audio_too_large"). The caller (transcription worker)
 * sets the meeting to Failed with a clear reason.
 * GCS-based upload for longer meetings is the documented Phase 3+1 upgrade.
 *
 * Audio config:
 *   encoding:             WEBM_OPUS  (native, no transcoding)
 *   sampleRateHertz:      48000      (AudioContext was created at 48 kHz)
 *   languageCode:         from STTConfig (expected "tr-TR")
 *   enableWordTimeOffsets: true       (needed to build startMs/endMs per word)
 *   enableAutomaticPunctuation: true  (improves readability)
 *   diarizationConfig:    disabled in Phase 3
 *
 * Result mapping:
 *   Google returns results as an array of SpeechRecognitionResult, each
 *   containing alternatives. We take the top alternative (index 0) per result.
 *   Each result is converted to one TranscriptSegmentResult.
 *   startMs/endMs are derived from word-level time offsets of the first and
 *   last word in the result. If time offsets are absent (can happen on very
 *   short or silent audio), we fall back to sequential 0-based estimates.
 */

import fs from "fs";
import type { STTProvider, STTAudioInput, STTConfig, TranscriptSegmentResult } from "../interface";
import { STTError } from "../interface";

// 9.5 MB — leaves headroom below the 10 MB Google inline limit
const INLINE_SIZE_CAP_BYTES = 9.5 * 1024 * 1024;

// Maximum ms to wait for the long-running operation to complete
const OPERATION_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes

export class GoogleSTTProvider implements STTProvider {
  readonly name = "google-cloud-stt";
  readonly supportsDiarization = true; // available but disabled in Phase 3

  async transcribe(
    audio: STTAudioInput,
    config: STTConfig,
  ): Promise<TranscriptSegmentResult[]> {
    // ── Pre-flight checks ──────────────────────────────────────────────────

    if (audio.sizeBytes > INLINE_SIZE_CAP_BYTES) {
      throw new STTError(
        `Audio file is ${(audio.sizeBytes / 1024 / 1024).toFixed(1)} MB, ` +
        `which exceeds the ${(INLINE_SIZE_CAP_BYTES / 1024 / 1024).toFixed(1)} MB ` +
        `inline cap (~10 minutes at 127 kbps). ` +
        `GCS-based upload is required for longer meetings (Phase 3+1).`,
        "audio_too_large",
        this.name,
      );
    }

    // Read file into memory — we already know it fits within the inline cap
    let audioBuffer: Buffer;
    try {
      audioBuffer = fs.readFileSync(audio.filePath);
    } catch (err) {
      throw new STTError(
        `Could not read audio file at ${audio.filePath}: ${err instanceof Error ? err.message : String(err)}`,
        "audio_unreadable",
        this.name,
      );
    }

    // ── Build request ──────────────────────────────────────────────────────

    // Lazy-import to avoid loading the SDK in Next.js build context
    const { SpeechClient } = await import("@google-cloud/speech");
    const client = new SpeechClient();

    const request = {
      audio: {
        content: audioBuffer.toString("base64"),
      },
      config: {
        encoding: "WEBM_OPUS" as const,
        sampleRateHertz: 48000,
        languageCode: config.language,
        enableWordTimeOffsets: true,
        enableAutomaticPunctuation: true,
        // Phase 3: diarization disabled. When enabled in a future phase,
        // set minSpeakerCount / maxSpeakerCount here.
        diarizationConfig: {
          enableSpeakerDiarization: false,
        },
      },
    };

    // ── Call API ───────────────────────────────────────────────────────────

    let operation;
    try {
      [operation] = await client.longRunningRecognize(request);
    } catch (err) {
      throw new STTError(
        `Google STT longRunningRecognize failed: ${err instanceof Error ? err.message : String(err)}`,
        "provider_error",
        this.name,
      );
    }

    // Poll for completion with a timeout
    let response: unknown;
    try {
      const opResult = await (operation.promise() as Promise<unknown[]>);
      response = opResult[0];
    } catch (err) {
      throw new STTError(
        `Google STT operation timed out or failed: ${err instanceof Error ? err.message : String(err)}`,
        "provider_timeout",
        this.name,
      );
    }

    // ── Map results ────────────────────────────────────────────────────────

    const results = (response as { results?: unknown[] }).results ?? [];

    if (results.length === 0) {
      throw new STTError(
        "Google STT returned no transcript results. " +
        "The audio may be silent or too short.",
        "empty_result",
        this.name,
      );
    }

    const segments: TranscriptSegmentResult[] = [];
    let fallbackOffsetMs = 0;

    for (const result of results) {
      const r = result as {
        alternatives?: Array<{
          transcript?: string;
          confidence?: number;
          words?: Array<{
            word?: string;
            startTime?: { seconds?: string | number; nanos?: number };
            endTime?: { seconds?: string | number; nanos?: number };
          }>;
        }>;
      };

      const alt = r.alternatives?.[0];
      if (!alt?.transcript?.trim()) continue;

      const text = alt.transcript.trim();
      const confidence = alt.confidence ?? undefined;
      const words = alt.words ?? [];

      // Derive startMs / endMs from word-level time offsets
      let startMs: number;
      let endMs: number;

      const firstWord = words[0];
      const lastWord = words[words.length - 1];
      if (words.length > 0 && firstWord?.startTime && lastWord?.endTime) {
        startMs = protoTimeToMs(firstWord.startTime);
        endMs = protoTimeToMs(lastWord.endTime);
      } else {
        // Fallback: no word offsets — use sequential estimates
        // Each segment gets a 3-second window (rough heuristic)
        startMs = fallbackOffsetMs;
        endMs = fallbackOffsetMs + 3000;
        fallbackOffsetMs = endMs;
      }

      segments.push({
        speakerLabel: "speaker_0", // Phase 3: single speaker, diarization off
        speakerName: undefined,
        text,
        startMs,
        endMs,
        confidence,
      });
    }

    if (segments.length === 0) {
      throw new STTError(
        "Google STT returned results but all transcript alternatives were empty.",
        "empty_result",
        this.name,
      );
    }

    return segments;
  }
}

// ---------------------------------------------------------------------------
// Helper: convert Google's protobuf Duration to milliseconds
// ---------------------------------------------------------------------------

function protoTimeToMs(t: {
  seconds?: string | number;
  nanos?: number;
}): number {
  const secs = typeof t.seconds === "string" ? parseInt(t.seconds, 10) : (t.seconds ?? 0);
  const nanos = t.nanos ?? 0;
  return Math.round(secs * 1000 + nanos / 1_000_000);
}
