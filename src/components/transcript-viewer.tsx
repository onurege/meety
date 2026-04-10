interface TranscriptSegment {
  id: string;
  speakerLabel: string;
  speakerName: string | null;
  text: string;
  startMs: number;
  endMs: number;
  confidence: number | null;
}

interface TranscriptViewerProps {
  segments: TranscriptSegment[];
  highlightedSegmentId?: string | null;
}

export function TranscriptViewer({
  segments,
  highlightedSegmentId,
}: TranscriptViewerProps) {
  if (segments.length === 0) return null;

  return (
    <section className="mt-6">
      <div className="rounded-2xl bg-white shadow-sm ring-1 ring-zinc-200/60">
        <div className="px-5 pt-4 pb-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[12px] font-medium uppercase tracking-wider text-zinc-400">
              Transkript
            </h2>
            <span className="text-[11px] text-zinc-300">
              {segments.length} bölüm
            </span>
          </div>
        </div>
        <div className="max-h-[420px] overflow-y-auto px-5 pb-4">
          <div className="space-y-3">
            {segments.map((seg) => {
              const isHighlighted = seg.id === highlightedSegmentId;
              return (
                <div
                  key={seg.id}
                  id={seg.id}
                  className={`rounded-xl px-3 py-2 transition-colors ${
                    isHighlighted
                      ? "bg-blue-50/80 ring-1 ring-blue-200/60"
                      : "hover:bg-zinc-50/50"
                  }`}
                >
                  <div className="flex items-baseline gap-2">
                    <span className="text-[12px] font-medium text-zinc-500">
                      {seg.speakerName || formatSpeakerLabel(seg.speakerLabel)}
                    </span>
                    <span className="text-[11px] text-zinc-300 tabular-nums">
                      {formatMs(seg.startMs)}
                    </span>
                    {seg.confidence !== null && seg.confidence < 0.7 && (
                      <span
                        className="text-[11px] text-amber-400"
                        title="Low confidence"
                      >
                        ~
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-zinc-600">
                    {seg.text}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

function formatMs(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function formatSpeakerLabel(label: string): string {
  const match = label.match(/^speaker_(\d+)$/);
  if (match) return `Speaker ${parseInt(match[1], 10) + 1}`;
  return label;
}
