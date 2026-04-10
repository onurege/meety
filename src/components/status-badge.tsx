import type { MeetingStatus } from "@/generated/prisma/client";

const STATUS_CONFIG: Record<
  MeetingStatus,
  { label: string; dot: string; bg: string; text: string }
> = {
  Scheduled: {
    label: "Planlandı",
    dot: "bg-zinc-400",
    bg: "bg-zinc-50",
    text: "text-zinc-600",
  },
  BotJoining: {
    label: "Katılıyor",
    dot: "bg-blue-400",
    bg: "bg-blue-50",
    text: "text-blue-700",
  },
  InMeeting: {
    label: "Kayıtta",
    dot: "bg-emerald-400",
    bg: "bg-emerald-50",
    text: "text-emerald-700",
  },
  Processing: {
    label: "İşleniyor",
    dot: "bg-amber-400",
    bg: "bg-amber-50",
    text: "text-amber-700",
  },
  Completed: {
    label: "Tamamlandı",
    dot: "bg-emerald-500",
    bg: "bg-emerald-50",
    text: "text-emerald-700",
  },
  Failed: {
    label: "Başarısız",
    dot: "bg-red-400",
    bg: "bg-red-50",
    text: "text-red-600",
  },
};

export function StatusBadge({ status }: { status: MeetingStatus }) {
  const config = STATUS_CONFIG[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${config.bg} ${config.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${config.dot}`} />
      {config.label}
    </span>
  );
}
