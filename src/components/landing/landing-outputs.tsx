export function LandingOutputs() {
  const outputs = [
    {
      label: "Genel özet",
      description: "Toplantının ana başlıklarını tek bakışta görün.",
      dot: "bg-emerald-400",
    },
    {
      label: "Kararlar",
      description: "Hangi konuda ne karara varıldığını netleştirin.",
      dot: "bg-blue-400",
    },
    {
      label: "Aksiyonlar",
      description: "Kim ne yapacak, hangi iş takip edilmeli görün.",
      dot: "bg-amber-400",
    },
    {
      label: "Riskler ve takipler",
      description: "Belirsizlikleri ve sonraki adımları kaçırmayın.",
      dot: "bg-red-400",
    },
  ];

  return (
    <section className="bg-white">
      <div className="mx-auto max-w-6xl px-6 py-20">
        <div className="text-center">
          <p className="text-[12px] font-medium uppercase tracking-widest text-zinc-400">
            Çıktılar
          </p>
          <h2 className="mt-3 text-[24px] font-bold tracking-tight text-zinc-900">
            Her toplantıdan yapılandırılmış sonuçlar
          </h2>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {outputs.map((item) => (
            <div
              key={item.label}
              className="rounded-2xl bg-[#f8f9fa] px-6 py-5 ring-1 ring-zinc-200/40"
            >
              <div className="flex items-center gap-2.5">
                <span
                  className={`h-2 w-2 rounded-full ${item.dot}`}
                />
                <h3 className="text-[14px] font-semibold text-zinc-800">
                  {item.label}
                </h3>
              </div>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">
                {item.description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
