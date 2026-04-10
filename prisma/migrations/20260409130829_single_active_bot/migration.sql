-- Migration: single_active_bot
-- Adds meetingCode, MeetingActiveLock, and MeetingAccess.
-- Safe for a live database: nullable column added first, backfilled,
-- then constrained NOT NULL.
--
-- Sections:
--   1. DDL — new column + new tables
--   2. Backfill — populate meetingCode for existing rows
--   3. Backfill — Owner access rows for existing meetings
--   4. Backfill — active locks for currently-in-flight meetings
--   5. Tighten — NOT NULL + check constraint + final index

-- ============================================================
-- 1. DDL
-- ============================================================

-- 1a. Add meeting_code to meetings (nullable until backfill)
ALTER TABLE "meetings" ADD COLUMN "meeting_code" TEXT;

-- 1b. Create MeetingAccessRole enum
CREATE TYPE "MeetingAccessRole" AS ENUM ('Owner', 'Subscriber');

-- 1c. Create meeting_active_locks
--     PK on meeting_code is the race-safety mechanism:
--     two concurrent INSERTs for the same code will conflict at the DB level.
CREATE TABLE "meeting_active_locks" (
    "meeting_code" TEXT NOT NULL,
    "meeting_id"   TEXT NOT NULL,
    "acquired_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "meeting_active_locks_pkey" PRIMARY KEY ("meeting_code")
);

-- 1d. Create meeting_access
CREATE TABLE "meeting_access" (
    "id"          TEXT NOT NULL,
    "meeting_id"  TEXT NOT NULL,
    "user_id"     TEXT NOT NULL,
    "role"        "MeetingAccessRole" NOT NULL DEFAULT 'Subscriber',
    "attached_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "meeting_access_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "meeting_access_meeting_id_fkey"
        FOREIGN KEY ("meeting_id")
        REFERENCES "meetings"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- Unique: one access row per user per meeting run (idempotent resubmit)
CREATE UNIQUE INDEX "meeting_access_meeting_id_user_id_key"
    ON "meeting_access"("meeting_id", "user_id");

-- Index: drives "my meetings" list query (filter by user_id)
CREATE INDEX "meeting_access_user_id_idx"
    ON "meeting_access"("user_id");

-- ============================================================
-- 2. Backfill: derive meeting_code from meet_url for existing rows
-- ============================================================

UPDATE "meetings"
SET "meeting_code" = substring(
    "meet_url"
    FROM 'meet\.google\.com/([a-z]{3}-[a-z]{4}-[a-z]{3})'
)
WHERE "meeting_code" IS NULL;

-- ============================================================
-- 3. Backfill: Owner access rows for all existing meetings
-- ============================================================

INSERT INTO "meeting_access" ("id", "meeting_id", "user_id", "role", "attached_at")
SELECT
    gen_random_uuid()::text,
    "id",
    "created_by_id",
    'Owner',
    "created_at"
FROM "meetings"
ON CONFLICT ("meeting_id", "user_id") DO NOTHING;

-- ============================================================
-- 4. Backfill: active locks for currently in-flight meetings
-- If there are multiple active rows for the same code (shouldn't
-- happen on a clean DB, but guard against it), keep only the
-- most recently created one.
-- ============================================================

INSERT INTO "meeting_active_locks" ("meeting_code", "meeting_id", "acquired_at")
SELECT DISTINCT ON ("meeting_code")
    "meeting_code",
    "id",
    "created_at"
FROM "meetings"
WHERE "status" IN ('Scheduled', 'BotJoining', 'InMeeting', 'Processing')
  AND "meeting_code" IS NOT NULL
ORDER BY "meeting_code", "created_at" DESC
ON CONFLICT ("meeting_code") DO NOTHING;

-- ============================================================
-- 5. Tighten: NOT NULL + check constraint + index
-- ============================================================

-- Any row whose meet_url did not match the pattern stays NULL.
-- Give it a safe sentinel rather than failing the migration.
UPDATE "meetings"
SET "meeting_code" = 'unknown'
WHERE "meeting_code" IS NULL;

ALTER TABLE "meetings"
    ALTER COLUMN "meeting_code" SET NOT NULL;

ALTER TABLE "meetings"
    ADD CONSTRAINT "meetings_meeting_code_format"
    CHECK ("meeting_code" ~ '^[a-z]{3}-[a-z]{4}-[a-z]{3}$' OR "meeting_code" = 'unknown');

-- Drop the old (meetUrl, status) index — superseded by meetingCode index
DROP INDEX IF EXISTS "meetings_meet_url_status_idx";

-- Index for fast lock-check + listing by code
CREATE INDEX "meetings_meeting_code_idx" ON "meetings"("meeting_code");
