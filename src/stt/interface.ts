/**
 * STT Provider Interface — Phase 3 final shape.
 *
 * Derived from Phase 2B findings:
 *   - Audio format: audio/webm;codecs=opus, 48 kHz, ~127 kbps
 *   - Delivery: file on disk, not a stream
 *   - Processing: post-meeting batch, not live
 *
 * The interface is intentionally narrow — one transcribe() method.
 * Streaming transcription is a different capability and will get its
 * own interface when needed. No unused abstractions here.
 */

// ---------------------------------------------------------------------------
// Input / config types
// ---------------------------------------------------------------------------

export interface STTAudioInput {
  /** Absolute path to the audio file on disk. */
  filePath: string;
  /** MIME type as captured: "audio/webm;codecs=opus". */
  mimeType: string;
  /** File size in bytes — used for inline-cap checks before reading. */
  sizeBytes: number;
  /** Capture window in milliseconds — used for routing decisions. */
  durationMs: number;
}

export interface STTConfig {
  /**
   * BCP-47 language code. Primary: "tr-TR" (Turkish).
   * Must be passed explicitly — no default — so callers are intentional.
   */
  language: string;
  /**
   * Request speaker diarization from the provider if supported.
   * Phase 3: always false. Wired up in Phase 3+1 or later.
   */
  enableDiarization: boolean;
}

// ---------------------------------------------------------------------------
// Output type
// ---------------------------------------------------------------------------

export interface TranscriptSegmentResult {
  /**
   * Provider-assigned speaker label: "speaker_0", "speaker_1", etc.
   * When diarization is disabled this is always "speaker_0".
   */
  speakerLabel: string;
  /** Resolved speaker name if diarization maps to one. Null in Phase 3. */
  speakerName?: string;
  /** Transcribed text for this segment. */
  text: string;
  /** Start offset from the beginning of the audio, in milliseconds. */
  startMs: number;
  /** End offset from the beginning of the audio, in milliseconds. */
  endMs: number;
  /** Provider confidence 0.0–1.0. Null if provider does not return it. */
  confidence?: number;
}

// ---------------------------------------------------------------------------
// Provider interface
// ---------------------------------------------------------------------------

export interface STTProvider {
  /** Human-readable provider identifier, e.g. "google-cloud-stt". */
  readonly name: string;
  /** Whether this provider supports speaker diarization. */
  readonly supportsDiarization: boolean;
  /**
   * Transcribe the given audio file and return ordered transcript segments.
   * Implementations are responsible for all provider-specific API calls,
   * retries, and result mapping.
   * Throws STTError on unrecoverable failure.
   */
  transcribe(
    audio: STTAudioInput,
    config: STTConfig,
  ): Promise<TranscriptSegmentResult[]>;
}

// ---------------------------------------------------------------------------
// Error type
// ---------------------------------------------------------------------------

export class STTError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "audio_too_large"   // file exceeds inline cap
      | "audio_unreadable"  // file missing or I/O error
      | "provider_error"    // STT API returned an error
      | "provider_timeout"  // STT API did not respond in time
      | "empty_result",     // STT returned no segments
    public readonly providerName: string,
  ) {
    super(message);
    this.name = "STTError";
  }
}
