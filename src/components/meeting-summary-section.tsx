interface MeetingSummary {
  generalSummary: string;
  shortSummary: string;
  analysisModel: string | null;
}

export function MeetingSummarySection({
  summary,
}: {
  summary: MeetingSummary;
}) {
  return (
    <section className="mt-8">
      {/* Short summary — prominent callout */}
      <div className="rounded-2xl bg-white px-5 py-4 shadow-sm ring-1 ring-zinc-200/60">
        <h2 className="text-[12px] font-medium uppercase tracking-wider text-zinc-400">
          Özet
        </h2>
        <p className="mt-2 text-[14px] font-medium leading-relaxed text-zinc-800">
          {summary.shortSummary}
        </p>
      </div>

      {/* General summary — full detail */}
      <div className="mt-3 rounded-2xl bg-white px-5 py-4 shadow-sm ring-1 ring-zinc-200/60">
        <h2 className="text-[12px] font-medium uppercase tracking-wider text-zinc-400">
          Detaylı Özet
        </h2>
        <p className="mt-2 text-[13px] leading-relaxed text-zinc-600 whitespace-pre-wrap">
          {summary.generalSummary}
        </p>
        {summary.analysisModel && (
          <p className="mt-3 text-[11px] text-zinc-300">
            {summary.analysisModel} ile analiz edildi
          </p>
        )}
      </div>
    </section>
  );
}
