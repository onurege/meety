"use client";

import { useState } from "react";
import { trpc } from "@/lib/trpc";
import type {
  MeetingStatus,
  MeetingAccessRole,
} from "@/generated/prisma/client";

interface OwnerActionsProps {
  meetingId: string;
  status: MeetingStatus;
  viewerRole: MeetingAccessRole;
  hasAudio: boolean;
  segmentCount: number;
}

type ConfirmState = "idle" | "confirm" | "loading";

export function OwnerActions({
  meetingId,
  status,
  viewerRole,
  hasAudio,
  segmentCount,
}: OwnerActionsProps) {
  if (viewerRole !== "Owner") return null;
  if (status !== "Completed" && status !== "Failed") return null;

  const showReprocess = hasAudio;
  const showReanalyze = segmentCount > 0;
  if (!showReprocess && !showReanalyze) return null;

  return (
    <section className="mt-6 rounded-2xl bg-white px-5 py-4 shadow-sm ring-1 ring-zinc-200/60">
      <h2 className="text-[12px] font-medium uppercase tracking-wider text-zinc-400">
        Kurtarma İşlemleri
      </h2>
      <p className="mt-1 text-[12px] text-zinc-300">
        Yalnızca toplantı sahibi kullanabilir.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        {showReprocess && <ReprocessButton meetingId={meetingId} />}
        {showReanalyze && <ReanalyzeButton meetingId={meetingId} />}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Reprocess button
// ---------------------------------------------------------------------------

function ReprocessButton({ meetingId }: { meetingId: string }) {
  const utils = trpc.useUtils();
  const [confirmState, setConfirmState] = useState<ConfirmState>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const reprocess = trpc.meeting.reprocess.useMutation({
    onSuccess: () => {
      void utils.meeting.get.invalidate({ id: meetingId });
      setConfirmState("idle");
    },
    onError: (err) => {
      setErrorMsg(err.message);
      setConfirmState("idle");
    },
  });

  function handleClick() {
    if (confirmState === "idle") {
      setErrorMsg(null);
      setConfirmState("confirm");
      return;
    }
    if (confirmState === "confirm") {
      setConfirmState("loading");
      reprocess.mutate({ id: meetingId });
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <button
          onClick={handleClick}
          disabled={confirmState === "loading"}
          className={`rounded-xl px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            confirmState === "confirm"
              ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200/60 hover:bg-amber-100"
              : "bg-zinc-50 text-zinc-600 ring-1 ring-zinc-200/60 hover:bg-zinc-100"
          }`}
        >
          {confirmState === "loading"
            ? "Yeniden işleniyor..."
            : confirmState === "confirm"
              ? "Yeniden işlensin mi?"
              : "Transkripti yeniden işle"}
        </button>
        {confirmState === "confirm" && (
          <button
            onClick={() => setConfirmState("idle")}
            className="text-[12px] text-zinc-400 hover:text-zinc-600 transition-colors"
          >
            İptal
          </button>
        )}
      </div>
      {confirmState === "idle" && (
        <p className="text-[11px] text-zinc-300">
          Kayıtlı ses üzerinde konuşma-metin dönüşümünü yeniden çalıştırır.
        </p>
      )}
      {errorMsg && <p className="text-[12px] text-red-500">{errorMsg}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Reanalyze button
// ---------------------------------------------------------------------------

function ReanalyzeButton({ meetingId }: { meetingId: string }) {
  const utils = trpc.useUtils();
  const [confirmState, setConfirmState] = useState<ConfirmState>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const reanalyze = trpc.meeting.reanalyze.useMutation({
    onSuccess: () => {
      void utils.meeting.get.invalidate({ id: meetingId });
      setConfirmState("idle");
    },
    onError: (err) => {
      setErrorMsg(err.message);
      setConfirmState("idle");
    },
  });

  function handleClick() {
    if (confirmState === "idle") {
      setErrorMsg(null);
      setConfirmState("confirm");
      return;
    }
    if (confirmState === "confirm") {
      setConfirmState("loading");
      reanalyze.mutate({ id: meetingId });
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <button
          onClick={handleClick}
          disabled={confirmState === "loading"}
          className={`rounded-xl px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            confirmState === "confirm"
              ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200/60 hover:bg-amber-100"
              : "bg-zinc-50 text-zinc-600 ring-1 ring-zinc-200/60 hover:bg-zinc-100"
          }`}
        >
          {confirmState === "loading"
            ? "Yeniden analiz ediliyor..."
            : confirmState === "confirm"
              ? "Yeniden analiz edilsin mi?"
              : "Yeniden analiz et"}
        </button>
        {confirmState === "confirm" && (
          <button
            onClick={() => setConfirmState("idle")}
            className="text-[12px] text-zinc-400 hover:text-zinc-600 transition-colors"
          >
            İptal
          </button>
        )}
      </div>
      {confirmState === "idle" && (
        <p className="text-[11px] text-zinc-300">
          Mevcut transkript üzerinde yapay zekâ analizini yeniden çalıştırır.
        </p>
      )}
      {errorMsg && <p className="text-[12px] text-red-500">{errorMsg}</p>}
    </div>
  );
}
