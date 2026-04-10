"use client";

import Link from "next/link";
import { trpc } from "@/lib/trpc";
import { StatusBadge } from "@/components/status-badge";
import { parseFailureReason, getFailureCopy } from "@/lib/failure-reason";

export default function MeetingsListPage() {
  const { data, isLoading, error } = trpc.meeting.list.useQuery();

  return (
    <div>
      {/* Page header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-zinc-900">
            Toplantılar
          </h1>
          <p className="mt-0.5 text-[13px] text-zinc-400">
            Toplantı kayıtlarınız ve analizleriniz
          </p>
        </div>
        <Link
          href="/meetings/new"
          className="rounded-xl bg-zinc-900 px-4 py-2 text-[13px] font-medium text-white shadow-sm hover:bg-zinc-800 transition-colors"
        >
          Yeni toplantı
        </Link>
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="mt-10 flex justify-center">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-zinc-200 border-t-zinc-500" />
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="mt-8 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-zinc-200/60">
          <p className="text-[13px] text-red-600">{error.message}</p>
        </div>
      )}

      {/* Empty state */}
      {data && data.meetings.length === 0 && (
        <div className="mt-10 rounded-2xl bg-white p-10 text-center shadow-sm ring-1 ring-zinc-200/60">
          <p className="text-[13px] text-zinc-400">Henüz toplantı yok</p>
          <Link
            href="/meetings/new"
            className="mt-3 inline-block text-[13px] font-medium text-zinc-700 hover:text-zinc-900 transition-colors"
          >
            İlk toplantınızı ekleyin
          </Link>
        </div>
      )}

      {/* Meeting list */}
      {data && data.meetings.length > 0 && (
        <div className="mt-6 space-y-2">
          {data.meetings.map((meeting) => {
            const failureHeadline =
              meeting.status === "Failed" && meeting.failureReason
                ? getFailureCopy(parseFailureReason(meeting.failureReason).code)
                    .headline
                : null;

            return (
              <Link
                key={meeting.id}
                href={`/meetings/${meeting.id}`}
                className="grid grid-cols-[1fr_auto_140px] items-center gap-4 rounded-2xl bg-white px-5 py-4 shadow-sm ring-1 ring-zinc-200/60 hover:ring-zinc-300/80 transition-all"
              >
                {/* Left: identity */}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-[14px] font-medium text-zinc-800">
                      {meeting.title || meeting.meetingCode || meeting.meetUrl}
                    </p>
                    {meeting.role === "Subscriber" && (
                      <span className="shrink-0 rounded-md bg-zinc-100 px-1.5 py-0.5 text-[11px] font-medium text-zinc-400">
                        İzleyici
                      </span>
                    )}
                  </div>
                </div>

                {/* Middle: timestamp */}
                <p className="shrink-0 text-[12px] text-zinc-300 tabular-nums whitespace-nowrap">
                  {new Date(meeting.createdAt).toLocaleString("tr-TR")}
                </p>

                {/* Right: status rail — fixed 140px, right-aligned, stacked */}
                <div className="flex flex-col items-end gap-1">
                  <StatusBadge status={meeting.status} />
                  {failureHeadline && (
                    <span className="max-w-[140px] truncate text-[11px] text-zinc-400 text-right">
                      {failureHeadline}
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
