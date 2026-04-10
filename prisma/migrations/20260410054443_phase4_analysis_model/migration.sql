-- Migration: phase4_analysis_model
-- Adds analysis_model column to meeting_summaries.
-- Nullable — existing rows (if any) are unaffected.
-- Stores the full model identifier used for analysis,
-- e.g. "claude-3-5-sonnet-20241022".

ALTER TABLE "meeting_summaries"
  ADD COLUMN "analysis_model" TEXT;
