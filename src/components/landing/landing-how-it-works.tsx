export function LandingHowItWorks() {
  const steps = [
    {
      number: "1",
      title: "Toplantı linkini paylaşın",
      description: "Google Meet linkinizi ekleyin ve kaydı başlatın.",
    },
    {
      number: "2",
      title: "Bot toplantıya katılsın",
      description: "Bot, toplantıya katılır ve görüşmeyi dinler.",
    },
    {
      number: "3",
      title: "Çıktıları anında görün",
      description:
        "Özet, kararlar, aksiyonlar, riskler ve takip maddeleri hazır hale gelir.",
    },
  ];

  return (
    <section id="nasil-calisir" className="mx-auto max-w-6xl px-6 py-20">
      <div className="text-center">
        <p className="text-[12px] font-medium uppercase tracking-widest text-zinc-400">
          Nasıl çalışır
        </p>
        <h2 className="mt-3 text-[24px] font-bold tracking-tight text-zinc-900">
          Üç adımda toplantı zekâsı
        </h2>
      </div>

      <div className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-3">
        {steps.map((step) => (
          <div key={step.number} className="text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-zinc-900 text-[14px] font-semibold text-white">
              {step.number}
            </div>
            <h3 className="mt-4 text-[15px] font-semibold text-zinc-800">
              {step.title}
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">
              {step.description}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
