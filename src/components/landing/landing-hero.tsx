import Link from "next/link";

export function LandingHero() {
  return (
    <section className="mx-auto max-w-6xl px-6 pt-20 pb-16">
      <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-2">
        {/* Left: copy */}
        <div>
          <p className="text-[12px] font-medium uppercase tracking-widest text-zinc-400">
            Kurumsal toplantı zekâsı
          </p>
          <h1 className="mt-4 text-[32px] font-bold leading-[1.2] tracking-tight text-zinc-900 sm:text-[38px]">
            Toplantılar bittiğinde sadece kayıt değil, net sonuçlar elinizde
            olsun.
          </h1>
          <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-zinc-500">
            Meetera, Google Meet görüşmelerinize katılır; toplantı sonunda özet,
            kararlar, aksiyonlar, riskler ve takip maddelerini otomatik olarak
            çıkarır.
          </p>
          <div className="mt-8 flex items-center gap-3">
            <Link
              href="/auth/signin"
              className="rounded-xl bg-zinc-900 px-5 py-2.5 text-[14px] font-medium text-white shadow-sm hover:bg-zinc-800 transition-colors"
            >
              Hemen Başlayın
            </Link>
            <a
              href="#nasil-calisir"
              className="rounded-xl bg-white px-5 py-2.5 text-[14px] font-medium text-zinc-600 shadow-sm ring-1 ring-zinc-200/60 hover:bg-zinc-50 transition-colors"
            >
              Nasıl Çalışır
            </a>
          </div>
        </div>

        {/* Right: product mockup */}
        <div className="relative">
          <div className="rounded-2xl bg-white p-5 shadow-lg ring-1 ring-zinc-200/60">
            {/* Mini summary card */}
            <div className="rounded-xl bg-zinc-50 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                Özet
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-600">
                Sprint planlama toplantısında öncelikler belirlendi. Q3
                hedeflerinin takibi için haftalık sync toplantısı kararlaştırıldı.
              </p>
            </div>

            {/* Mini insights */}
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-zinc-50 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-blue-500">
                  Kararlar
                </p>
                <div className="mt-2 space-y-1.5">
                  <div className="flex items-start gap-1.5">
                    <span className="mt-[5px] h-1 w-1 shrink-0 rounded-full bg-blue-400" />
                    <p className="text-[11px] text-zinc-500">
                      Haftalık sync toplantısı başlatılacak
                    </p>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <span className="mt-[5px] h-1 w-1 shrink-0 rounded-full bg-blue-400" />
                    <p className="text-[11px] text-zinc-500">
                      Proje öncelikleri güncellendi
                    </p>
                  </div>
                </div>
              </div>
              <div className="rounded-xl bg-zinc-50 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-amber-500">
                  Aksiyonlar
                </p>
                <div className="mt-2 space-y-1.5">
                  <div className="flex items-start gap-1.5">
                    <span className="mt-[5px] h-1 w-1 shrink-0 rounded-full bg-amber-400" />
                    <p className="text-[11px] text-zinc-500">
                      Roadmap güncellenmesi — Ahmet
                    </p>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <span className="mt-[5px] h-1 w-1 shrink-0 rounded-full bg-amber-400" />
                    <p className="text-[11px] text-zinc-500">
                      Kaynak planlama tablosu — Elif
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Mini transcript preview */}
            <div className="mt-3 rounded-xl bg-zinc-50 p-3">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                Transkript
              </p>
              <div className="mt-2 space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-[10px] font-medium text-zinc-400">
                    0:42
                  </span>
                  <p className="text-[11px] text-zinc-500">
                    Bu sprint&apos;te üç ana önceliği belirlememiz gerekiyor...
                  </p>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-[10px] font-medium text-zinc-400">
                    1:15
                  </span>
                  <p className="text-[11px] text-zinc-500">
                    Haftalık sync ile ilerleme takibi yapabiliriz...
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
