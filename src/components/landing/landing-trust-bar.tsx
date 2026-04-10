export function LandingTrustBar() {
  const items = [
    {
      title: "Türkçe toplantılar için tasarlandı",
      description:
        "Türkçe iş görüşmelerine optimize edilmiş transkripsiyon ve analiz.",
    },
    {
      title: "Google Meet ile doğal çalışma akışı",
      description:
        "Toplantı linkini paylaşın, bot katılsın. Ekstra kurulum gerekmez.",
    },
    {
      title: "Toplantıdan içgörüye tek akış",
      description:
        "Kayıt, transkript ve yapılandırılmış çıktı otomatik olarak üretilir.",
    },
  ];

  return (
    <section className="mx-auto max-w-6xl px-6 py-16">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {items.map((item) => (
          <div
            key={item.title}
            className="rounded-2xl bg-white px-5 py-5 shadow-sm ring-1 ring-zinc-200/60"
          >
            <p className="text-[14px] font-medium text-zinc-800">
              {item.title}
            </p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-400">
              {item.description}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
