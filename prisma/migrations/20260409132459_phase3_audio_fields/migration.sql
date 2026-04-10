-- Migration: phase3_audio_fields
-- Adds four audio artifact metadata columns to meetings.
-- All columns are nullable — existing rows are unaffected.
-- Written by bot-runner after the bot leaves the meeting, before enqueueing
-- the transcription job.

ALTER TABLE "meetings"
  ADD COLUMN "audio_path"        TEXT,
  ADD COLUMN "audio_size_bytes"  INTEGER,
  ADD COLUMN "audio_duration_ms" INTEGER,
  ADD COLUMN "audio_mime_type"   TEXT;
