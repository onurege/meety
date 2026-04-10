export function LandingAudiences() {
  const audiences = [
    {
      title: "Operasyon ekipleri",
      description:
        "Süreç toplantılarındaki karar ve takip maddelerini görünür kılın.",
    },
    {
      title: "Satış ekipleri",
      description:
        "Müşteri görüşmelerinden çıkan kritik maddeleri kayıt altına alın.",
    },
    {
      title: "Müşteri başarı ekipleri",
      description:
        "Müşteri beklentilerini, riskleri ve aksiyonları netleştirin.",
    },
    {
      title: "Yöneticiler",
      description:
        "Toplantıların çıktısını daha hızlı okuyun, daha hızlı karar verin.",
    },
  ];

  return (
    <section className="mx-auto max-w-6xl px-6 py-20">
      <div className="text-center">
        <p className="text-[12px] font-medium uppercase tracking-widest text-zinc-400">
          Kimler için
        </p>
        <h2 className="mt-3 text-[24px] font-bold tracking-tight text-zinc-900">
          Her ekip için yapılandırılmış toplantı çıktısı
        </h2>
      </div>

      <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {audiences.map((item) => (
          <div
            key={item.title}
            className="rounded-2xl bg-white px-6 py-5 shadow-sm ring-1 ring-zinc-200/60"
          >
            <h3 className="text-[14px] font-semibold text-zinc-800">
              {item.title}
            </h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-400">
              {item.description}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
