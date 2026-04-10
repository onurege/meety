import type { InsightType } from "@/generated/prisma/client";

interface InsightItem {
  id: string;
  text: string;
  ownerName: string | null;
  dueDateText: string | null;
  sourceSegmentIds: string[];
}

interface InsightListProps {
  type: InsightType;
  items: InsightItem[];
  onSourceClick?: (segmentId: string) => void;
}

const TYPE_CONFIG: Record<
  InsightType,
  { label: string; dot: string }
> = {
  Decision: { label: "Kararlar", dot: "bg-blue-400" },
  Action: { label: "Aksiyonlar", dot: "bg-amber-400" },
  Risk: { label: "Riskler", dot: "bg-red-400" },
  FollowUp: { label: "Takip Maddeleri", dot: "bg-zinc-400" },
};

export function InsightList({ type, items, onSourceClick }: InsightListProps) {
  const config = TYPE_CONFIG[type];
  if (items.length === 0) return null;

  return (
    <div className="rounded-2xl bg-white px-5 py-4 shadow-sm ring-1 ring-zinc-200/60">
      <h3 className="text-[12px] font-medium uppercase tracking-wider text-zinc-400">
        {config.label}
      </h3>
      <ul className="mt-3 space-y-2.5">
        {items.map((item) => (
          <li key={item.id} className="flex items-start gap-2.5">
            <span
              className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${config.dot}`}
            />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] leading-relaxed text-zinc-700">
                {item.text}
              </p>
              {(item.ownerName || item.dueDateText || item.sourceSegmentIds.length > 0) && (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {item.ownerName && (
                    <span className="text-[12px] text-zinc-400">
                      {item.ownerName}
                    </span>
                  )}
                  {item.ownerName && item.dueDateText && (
                    <span className="text-[12px] text-zinc-300">/</span>
                  )}
                  {item.dueDateText && (
                    <span className="text-[12px] text-zinc-400">
                      {item.dueDateText}
                    </span>
                  )}
                  {item.sourceSegmentIds.length > 0 && onSourceClick && (
                    <button
                      onClick={() => onSourceClick(item.sourceSegmentIds[0])}
                      className="rounded-md bg-zinc-50 px-1.5 py-0.5 text-[11px] font-medium text-zinc-400 ring-1 ring-zinc-200/60 hover:bg-zinc-100 hover:text-zinc-600 transition-colors"
                      title={`${item.sourceSegmentIds.length} kaynak bölüm`}
                    >
                      src {item.sourceSegmentIds.length}
                    </button>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
