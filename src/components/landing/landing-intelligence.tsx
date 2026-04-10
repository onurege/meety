export function LandingIntelligence() {
  return (
    <section className="bg-white">
      <div className="mx-auto max-w-6xl px-6 py-20">
        <div className="text-center">
          <h2 className="text-[24px] font-bold tracking-tight text-zinc-900">
            Ham konuşmayı, kurumsal çıktıya dönüştürün.
          </h2>
          <p className="mt-3 mx-auto max-w-xl text-[14px] leading-relaxed text-zinc-400">
            Meetera yalnızca kayıt üretmez; konuşmayı okunabilir, paylaşılabilir
            ve takip edilebilir hale getirir.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Left: transcript block */}
          <div className="rounded-2xl bg-[#f8f9fa] p-5 ring-1 ring-zinc-200/40">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Transkript
            </p>
            <div className="mt-3 space-y-2.5">
              {[
                {
                  time: "0:32",
                  text: "Bu çeyrek için üç ana önceliği konuşmamız gerekiyor.",
                },
                {
                  time: "1:08",
                  text: "Müşteri geri bildirimleri arasında en çok tekrarlanan konu raporlama altyapısı.",
                },
                {
                  time: "2:45",
                  text: "Raporlama sprint\u2019ine Mart başında başlamayı önerebilirim.",
                },
                {
                  time: "3:22",
                  text: "Kaynak planlaması için Elif ile ayrı bir toplantı yapalım.",
                },
              ].map((line) => (
                <div key={line.time} className="flex items-baseline gap-2.5">
                  <span className="shrink-0 text-[11px] font-medium tabular-nums text-zinc-300">
                    {line.time}
                  </span>
                  <p className="text-[12px] leading-relaxed text-zinc-500">
                    {line.text}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Right: structured output */}
          <div className="space-y-3">
            <div className="rounded-2xl bg-[#f8f9fa] p-5 ring-1 ring-zinc-200/40">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                Özet
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-600">
                Q3 öncelikleri belirlendi. Raporlama altyapısı en yüksek
                öncelik olarak seçildi. Kaynak planlaması için ayrı bir
                toplantı kararlaştırıldı.
              </p>
            </div>

            <div className="rounded-2xl bg-[#f8f9fa] p-5 ring-1 ring-zinc-200/40">
              <p className="text-[11px] font-medium uppercase tracking-wider text-blue-500">
                Kararlar
              </p>
              <div className="mt-2 space-y-1.5">
                <div className="flex items-start gap-2">
                  <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
                  <p className="text-[12px] text-zinc-600">
                    Raporlama altyapısı en yüksek öncelik olarak belirlendi
                  </p>
                </div>
                <div className="flex items-start gap-2">
                  <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
                  <p className="text-[12px] text-zinc-600">
                    Sprint başlangıç tarihi: Mart başı
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[#f8f9fa] p-5 ring-1 ring-zinc-200/40">
              <p className="text-[11px] font-medium uppercase tracking-wider text-amber-500">
                Aksiyonlar
              </p>
              <div className="mt-2 space-y-1.5">
                <div className="flex items-start gap-2">
                  <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                  <p className="text-[12px] text-zinc-600">
                    Kaynak planlama toplantısı — Elif
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
