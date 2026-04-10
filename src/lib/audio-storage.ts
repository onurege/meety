/**
 * Audio artifact storage helpers.
 *
 * MVP: files are stored on local disk under AUDIO_STORAGE_DIR.
 * Each meeting gets its own sub-directory keyed by meetingId.
 * The filename is always "audio.webm" — one file per meeting run.
 *
 * AUDIO_STORAGE_DIR defaults to /tmp/meety-audio.
 * Set it in the environment to point at a persistent volume in Docker.
 *
 * Future: when GCS support is added, getAudioPath() will return a
 * gs:// URI and ensureAudioDir() will become a no-op for cloud storage.
 * The Meeting.audioPath column already accommodates that.
 */

import fs from "fs";
import path from "path";

function getStorageRoot(): string {
  return process.env.AUDIO_STORAGE_DIR || "/tmp/meety-audio";
}

/**
 * Returns the directory path for a meeting's audio artifacts.
 * Does NOT create the directory — call ensureAudioDir first.
 */
export function getMeetingAudioDir(meetingId: string): string {
  return path.join(getStorageRoot(), meetingId);
}

/**
 * Returns the canonical audio file path for a meeting.
 * Does NOT create the directory — call ensureAudioDir first.
 */
export function getAudioPath(meetingId: string): string {
  return path.join(getMeetingAudioDir(meetingId), "audio.webm");
}

/**
 * Creates the per-meeting audio directory if it does not already exist.
 */
export function ensureAudioDir(meetingId: string): void {
  fs.mkdirSync(getMeetingAudioDir(meetingId), { recursive: true });
}

/**
 * Writes audio data to disk and returns metadata about the written file.
 * Creates the directory if needed.
 */
export function writeAudioFile(
  meetingId: string,
  data: Buffer,
): { filePath: string; sizeBytes: number } {
  ensureAudioDir(meetingId);
  const filePath = getAudioPath(meetingId);
  fs.writeFileSync(filePath, data);
  return { filePath, sizeBytes: data.length };
}

/**
 * Returns true if the audio file for a meeting exists on disk.
 */
export function audioFileExists(meetingId: string): boolean {
  return fs.existsSync(getAudioPath(meetingId));
}

/**
 * Returns the size in bytes of the audio file, or null if missing.
 */
export function getAudioFileSizeBytes(meetingId: string): number | null {
  const p = getAudioPath(meetingId);
  try {
    return fs.statSync(p).size;
  } catch {
    return null;
  }
}
