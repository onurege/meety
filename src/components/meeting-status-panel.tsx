import type { MeetingStatus } from "@/generated/prisma/client";

interface StatusConfig {
  headline: string;
  detail: string;
  indicator: "spinner" | "pulse";
}

const STATUS_CONFIG: Partial<Record<MeetingStatus, StatusConfig>> = {
  Scheduled: {
    headline: "Toplantının başlaması bekleniyor",
    detail:
      "Bot planlandı ve toplantı başladığında katılmayı deneyecek.",
    indicator: "spinner",
  },
  BotJoining: {
    headline: "Bot toplantıya katılıyor",
    detail:
      "Bot, Google Meet görüşmesine gidiyor ve kabul edilmeyi bekliyor.",
    indicator: "spinner",
  },
  InMeeting: {
    headline: "Kayıt devam ediyor",
    detail: "Bot toplantıda ve sesi kaydediyor.",
    indicator: "pulse",
  },
  Processing: {
    headline: "Transkript ve analiz oluşturuluyor",
    detail:
      "Toplantı sona erdi. Transkript ve yapılandırılmış çıktılar oluşturuluyor.",
    indicator: "spinner",
  },
};

export function MeetingStatusPanel({ status }: { status: MeetingStatus }) {
  const config = STATUS_CONFIG[status];
  if (!config) return null;

  return (
    <div className="mt-6 rounded-2xl bg-white px-5 py-4 shadow-sm ring-1 ring-zinc-200/60">
      <div className="flex items-start gap-3">
        {config.indicator === "spinner" ? <Spinner /> : <PulseIndicator />}
        <div>
          <p className="text-[13px] font-medium text-zinc-700">
            {config.headline}
          </p>
          <p className="mt-0.5 text-[13px] text-zinc-400">{config.detail}</p>
        </div>
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <div className="mt-0.5 h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-zinc-200 border-t-zinc-500" />
  );
}

function PulseIndicator() {
  return (
    <div className="relative mt-1 flex h-3 w-3 shrink-0 items-center justify-center">
      <div className="absolute h-3 w-3 animate-ping rounded-full bg-emerald-300 opacity-75" />
      <div className="h-2 w-2 rounded-full bg-emerald-400" />
    </div>
  );
}
