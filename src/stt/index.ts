/**
 * STT module public exports.
 * Import providers from their specific files; this file exports types only.
 */

export type {
  STTProvider,
  STTConfig,
  STTAudioInput,
  TranscriptSegmentResult,
} from "./interface";

export { STTError } from "./interface";
