"use client";

import { use, useState } from "react";
import Link from "next/link";
import { trpc } from "@/lib/trpc";
import { StatusBadge } from "@/components/status-badge";
import { MeetingStatusPanel } from "@/components/meeting-status-panel";
import { MeetingFailurePanel } from "@/components/meeting-failure-panel";
import { MeetingSummarySection } from "@/components/meeting-summary-section";
import { InsightList } from "@/components/insight-list";
import { TranscriptViewer } from "@/components/transcript-viewer";
import { OwnerActions } from "@/components/owner-actions";
import type { MeetingStatus } from "@/generated/prisma/client";

const ACTIVE_STATUSES: MeetingStatus[] = [
  "Scheduled",
  "BotJoining",
  "InMeeting",
  "Processing",
];

const POLL_INTERVAL_MS = 5000;

export default function MeetingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);

  const [highlightedSegmentId, setHighlightedSegmentId] = useState<
    string | null
  >(null);

  const { data, isLoading, error, isFetching } = trpc.meeting.get.useQuery(
    { id },
    {
      refetchInterval: (query) => {
        const status = query.state.data?.status;
        return status && ACTIVE_STATUSES.includes(status)
          ? POLL_INTERVAL_MS
          : false;
      },
    },
  );

  // ── Loading ──────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="flex justify-center pt-16">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-zinc-200 border-t-zinc-500" />
      </div>
    );
  }

  // ── Error ────────────────────────────────────────────────────────────────
  if (error) {
    return (
      <div className="rounded-2xl bg-red-50/50 p-6 ring-1 ring-red-200/60">
        <p className="text-[13px] text-red-600">{error.message}</p>
        <Link
          href="/meetings"
          className="mt-3 inline-block text-[13px] text-zinc-500 hover:text-zinc-700 transition-colors"
        >
          Toplantılara dön
        </Link>
      </div>
    );
  }

  if (!data) return null;

  const {
    id: meetingId,
    title,
    meetUrl,
    meetingCode,
    status,
    failureReason,
    startedAt,
    endedAt,
    createdAt,
    summary,
    insights,
    segments,
    viewerRole,
    segmentCount,
    hasAudio,
  } = data;

  const isActive = ACTIVE_STATUSES.includes(status);
  const isFailed = status === "Failed";
  const isCompleted = status === "Completed";

  return (
    <div>
      {/* Back link */}
      <Link
        href="/meetings"
        className="text-[13px] text-zinc-400 hover:text-zinc-600 transition-colors"
      >
        Toplantılara dön
      </Link>

      {/* ── Header ────────────────────────────────────────────────────────── */}
      <div className="mt-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-zinc-900 truncate">
            {title || meetingCode || "İsimsiz Toplantı"}
          </h1>
          <p className="mt-0.5 text-[13px] text-zinc-400 truncate">{meetUrl}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isFetching && !isLoading && (
            <div className="h-3.5 w-3.5 animate-spin rounded-full border border-zinc-200 border-t-zinc-400" />
          )}
          {viewerRole === "Subscriber" && (
            <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[11px] font-medium text-zinc-400">
              İzleyici
            </span>
          )}
          <StatusBadge status={status} />
        </div>
      </div>

      {/* ── Metadata row ──────────────────────────────────────────────────── */}
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-zinc-300">
        <span>Oluşturulma {new Date(createdAt).toLocaleString("tr-TR")}</span>
        {startedAt && (
          <span>Başlangıç {new Date(startedAt).toLocaleString("tr-TR")}</span>
        )}
        {endedAt && (
          <span>Bitiş {new Date(endedAt).toLocaleString("tr-TR")}</span>
        )}
      </div>

      {/* ── Active-state panel ────────────────────────────────────────────── */}
      {isActive && <MeetingStatusPanel status={status} />}

      {/* ── Failure panel ─────────────────────────────────────────────────── */}
      {isFailed && (
        <MeetingFailurePanel
          failureReason={failureReason}
          hasAudio={hasAudio}
          segmentCount={segmentCount}
          viewerRole={viewerRole}
        />
      )}

      {/* ── Summary ───────────────────────────────────────────────────────── */}
      {summary && <MeetingSummarySection summary={summary} />}

      {/* ── Structured insights ───────────────────────────────────────────── */}
      {insights.length > 0 && (
        <section className="mt-6 space-y-3">
          {(["Decision", "Action", "Risk", "FollowUp"] as const).map(
            (type) => (
              <InsightList
                key={type}
                type={type}
                items={insights.filter((i) => i.type === type)}
                onSourceClick={(segId) => {
                  setHighlightedSegmentId(segId);
                  setTimeout(() => {
                    document.getElementById(segId)?.scrollIntoView({
                      behavior: "smooth",
                      block: "center",
                    });
                  }, 50);
                }}
              />
            ),
          )}
        </section>
      )}

      {/* ── Transcript ────────────────────────────────────────────────────── */}
      <TranscriptViewer
        segments={segments}
        highlightedSegmentId={highlightedSegmentId}
      />

      {/* ── Processing placeholder ────────────────────────────────────────── */}
      {isActive &&
        !summary &&
        insights.length === 0 &&
        segments.length === 0 && (
          <div className="mt-8 rounded-2xl bg-white p-10 text-center shadow-sm ring-1 ring-zinc-200/60">
            <p className="text-[13px] text-zinc-400">
              Toplantı işlendikten sonra çıktılar burada görünecek.
            </p>
          </div>
        )}

      {/* ── Owner recovery actions ────────────────────────────────────────── */}
      {(isCompleted || isFailed) && (
        <OwnerActions
          meetingId={meetingId}
          status={status}
          viewerRole={viewerRole}
          hasAudio={hasAudio}
          segmentCount={segmentCount}
        />
      )}
    </div>
  );
}
