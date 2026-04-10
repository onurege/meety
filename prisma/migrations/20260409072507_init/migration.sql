-- CreateEnum
CREATE TYPE "MeetingStatus" AS ENUM ('Scheduled', 'BotJoining', 'InMeeting', 'Processing', 'Completed', 'Failed');

-- CreateEnum
CREATE TYPE "BotSessionStatus" AS ENUM ('Launching', 'Joining', 'WaitingAdmission', 'Connected', 'Disconnected', 'Failed');

-- CreateEnum
CREATE TYPE "InsightType" AS ENUM ('Decision', 'Action', 'Risk', 'FollowUp');

-- CreateTable
CREATE TABLE "meetings" (
    "id" TEXT NOT NULL,
    "meet_url" TEXT NOT NULL,
    "title" TEXT,
    "created_by_id" TEXT NOT NULL,
    "status" "MeetingStatus" NOT NULL DEFAULT 'Scheduled',
    "started_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),
    "failure_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meetings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_bot_sessions" (
    "id" TEXT NOT NULL,
    "meeting_id" TEXT NOT NULL,
    "join_attempted_at" TIMESTAMP(3),
    "admitted_at" TIMESTAMP(3),
    "left_at" TIMESTAMP(3),
    "status" "BotSessionStatus" NOT NULL DEFAULT 'Launching',
    "failure_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meeting_bot_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transcript_segments" (
    "id" TEXT NOT NULL,
    "meeting_id" TEXT NOT NULL,
    "speaker_label" TEXT NOT NULL,
    "speaker_name" TEXT,
    "text" TEXT NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "end_ms" INTEGER NOT NULL,
    "confidence" DOUBLE PRECISION,

    CONSTRAINT "transcript_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_summaries" (
    "id" TEXT NOT NULL,
    "meeting_id" TEXT NOT NULL,
    "general_summary" TEXT NOT NULL,
    "short_summary" TEXT NOT NULL,
    "generated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meeting_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_insights" (
    "id" TEXT NOT NULL,
    "meeting_id" TEXT NOT NULL,
    "type" "InsightType" NOT NULL,
    "text" TEXT NOT NULL,
    "owner_name" TEXT,
    "due_date_text" TEXT,
    "source_segment_ids" TEXT[],
    "confidence" DOUBLE PRECISION,

    CONSTRAINT "meeting_insights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_events" (
    "id" TEXT NOT NULL,
    "meeting_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "payload" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meeting_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "meetings_created_by_id_status_idx" ON "meetings"("created_by_id", "status");

-- CreateIndex
CREATE INDEX "meetings_meet_url_status_idx" ON "meetings"("meet_url", "status");

-- CreateIndex
CREATE INDEX "meeting_bot_sessions_meeting_id_idx" ON "meeting_bot_sessions"("meeting_id");

-- CreateIndex
CREATE INDEX "transcript_segments_meeting_id_start_ms_idx" ON "transcript_segments"("meeting_id", "start_ms");

-- CreateIndex
CREATE UNIQUE INDEX "meeting_summaries_meeting_id_key" ON "meeting_summaries"("meeting_id");

-- CreateIndex
CREATE INDEX "meeting_insights_meeting_id_type_idx" ON "meeting_insights"("meeting_id", "type");

-- CreateIndex
CREATE INDEX "meeting_events_meeting_id_created_at_idx" ON "meeting_events"("meeting_id", "created_at");

-- AddForeignKey
ALTER TABLE "meeting_bot_sessions" ADD CONSTRAINT "meeting_bot_sessions_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcript_segments" ADD CONSTRAINT "transcript_segments_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_summaries" ADD CONSTRAINT "meeting_summaries_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_insights" ADD CONSTRAINT "meeting_insights_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_events" ADD CONSTRAINT "meeting_events_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
