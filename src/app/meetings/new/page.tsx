"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { trpc } from "@/lib/trpc";

type NoticeState = {
  mode: "already_owner_of_active" | "attached_to_existing_run";
  meetingId: string;
  meetingCode: string;
  status: string;
};

export default function NewMeetingPage() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [stalledSession, setStalledSession] = useState(false);

  const createMeeting = trpc.meeting.create.useMutation({
    onSuccess: (result) => {
      if (result.mode === "created_new_run") {
        router.push(`/meetings/${result.meetingId}`);
      } else {
        setNotice({
          mode: result.mode,
          meetingId: result.meetingId,
          meetingCode: result.meetingCode,
          status: result.status,
        });
      }
    },
    onError: (err) => {
      if (err.message.includes("appears to have stalled")) {
        setStalledSession(true);
      } else {
        setError(err.message);
      }
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setStalledSession(false);
    createMeeting.mutate({ meetUrl: url });
  }

  // ── Already-owner notice ────────────────────────────────────────────────
  if (notice?.mode === "already_owner_of_active") {
    return (
      <NoticeCard
        title="Zaten kayıt altında"
        tone="neutral"
        description={
          <>
            Bu toplantı zaten kaydediliyor.{" "}
            <span className="font-mono text-[12px]">{notice.meetingCode}</span>{" "}
            oturumu şu anda <span className="lowercase">{notice.status}</span> durumunda.
          </>
        }
        primaryAction={
          <Link
            href={`/meetings/${notice.meetingId}`}
            className="rounded-xl bg-zinc-900 px-4 py-2 text-[13px] font-medium text-white shadow-sm hover:bg-zinc-800 transition-colors"
          >
            Toplantıyı görüntüle
          </Link>
        }
        secondaryAction={
          <button
            onClick={() => { setNotice(null); setUrl(""); }}
            className="text-[13px] text-zinc-400 hover:text-zinc-600 transition-colors"
          >
            Farklı bir toplantı ekle
          </button>
        }
      />
    );
  }

  // ── Subscriber attached notice ──────────────────────────────────────────
  if (notice?.mode === "attached_to_existing_run") {
    return (
      <NoticeCard
        title="İzleyici olarak eklendi"
        tone="info"
        description={
          <>
            Bu toplantı zaten kaydediliyor. {" "}
            <span className="font-mono text-[12px]">{notice.meetingCode}</span>{" "}
            oturumuna izleyici olarak eklendiniz. Bot şu anda{" "}
            <span className="lowercase">{notice.status}</span> durumunda.
          </>
        }
        primaryAction={
          <Link
            href={`/meetings/${notice.meetingId}`}
            className="rounded-xl bg-zinc-900 px-4 py-2 text-[13px] font-medium text-white shadow-sm hover:bg-zinc-800 transition-colors"
          >
            Toplantıyı görüntüle
          </Link>
        }
        secondaryAction={
          <button
            onClick={() => { setNotice(null); setUrl(""); }}
            className="text-[13px] text-zinc-400 hover:text-zinc-600 transition-colors"
          >
            Farklı bir toplantı ekle
          </button>
        }
      />
    );
  }

  // ── Stale-session retry ─────────────────────────────────────────────────
  if (stalledSession) {
    return (
      <NoticeCard
        title="Önceki oturum temizlendi"
        tone="warning"
        description="Bu toplantının önceki kayıt oturumu takılı kaldı ve temizlendi. Şimdi yeni bir kayıt oturumu başlatabilirsiniz."
        primaryAction={
          <button
            onClick={() => {
              setStalledSession(false);
              createMeeting.mutate({ meetUrl: url });
            }}
            disabled={createMeeting.isPending}
            className="rounded-xl bg-zinc-900 px-4 py-2 text-[13px] font-medium text-white shadow-sm hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
          >
            {createMeeting.isPending ? "Başlatılıyor..." : "Yeni kayıt başlat"}
          </button>
        }
        secondaryAction={
          <button
            onClick={() => { setStalledSession(false); setUrl(""); }}
            className="text-[13px] text-zinc-400 hover:text-zinc-600 transition-colors"
          >
            Farklı bir toplantı ekle
          </button>
        }
      />
    );
  }

  // ── Normal submit form ──────────────────────────────────────────────────
  return (
    <div>
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-zinc-900">
          Yeni toplantı
        </h1>
        <p className="mt-0.5 text-[13px] text-zinc-400">
          Google Meet linkini yapıştırın. Bot toplantıya katılmayı deneyecek.
        </p>
      </div>

      <div className="mt-8 max-w-lg rounded-2xl bg-white p-6 shadow-sm ring-1 ring-zinc-200/60">
        <form onSubmit={handleSubmit}>
          <label
            htmlFor="meetUrl"
            className="block text-[13px] font-medium text-zinc-700"
          >
            Google Meet Linki
          </label>
          <input
            id="meetUrl"
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://meet.google.com/abc-defg-hij"
            className="mt-2 block w-full rounded-xl border-0 bg-zinc-50 px-3.5 py-2.5 text-[14px] text-zinc-900 ring-1 ring-inset ring-zinc-200 placeholder:text-zinc-300 focus:ring-2 focus:ring-inset focus:ring-zinc-400 transition-shadow"
            disabled={createMeeting.isPending}
          />

          {error && (
            <p className="mt-3 text-[13px] text-red-500">{error}</p>
          )}

          <button
            type="submit"
            disabled={createMeeting.isPending || !url.trim()}
            className="mt-5 w-full rounded-xl bg-zinc-900 px-4 py-2.5 text-[13px] font-medium text-white shadow-sm hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
          >
            {createMeeting.isPending ? "Gönderiliyor..." : "Toplantıyı gönder"}
          </button>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared notice card for non-redirect outcomes
// ---------------------------------------------------------------------------

function NoticeCard({
  title,
  tone,
  description,
  primaryAction,
  secondaryAction,
}: {
  title: string;
  tone: "neutral" | "info" | "warning";
  description: React.ReactNode;
  primaryAction: React.ReactNode;
  secondaryAction?: React.ReactNode;
}) {
  const borderColor =
    tone === "info"
      ? "ring-blue-200/60"
      : tone === "warning"
        ? "ring-amber-200/60"
        : "ring-zinc-200/60";

  const accentBg =
    tone === "info"
      ? "bg-blue-50"
      : tone === "warning"
        ? "bg-amber-50"
        : "bg-zinc-50";

  return (
    <div>
      <h1 className="text-lg font-semibold tracking-tight text-zinc-900">
        {title}
      </h1>
      <div
        className={`mt-6 max-w-lg rounded-2xl ${accentBg} p-6 ring-1 ${borderColor}`}
      >
        <p className="text-[13px] leading-relaxed text-zinc-600">
          {description}
        </p>
        <div className="mt-5 flex items-center gap-4">
          {primaryAction}
          {secondaryAction}
        </div>
      </div>
    </div>
  );
}
