"use client";

import { useState } from "react";

interface FaqItem {
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    question: "Meetera toplantıya nasıl katılır?",
    answer:
      "Google Meet linki paylaşıldığında bot toplantıya katılmak için istek gönderir. Toplantı sahibi botu kabul ettiğinde görüşmeyi izlemeye başlar.",
  },
  {
    question: "Türkçe toplantılarda çalışır mı?",
    answer:
      "Evet. Meetera, Türkçe toplantılar için tasarlanmış bir akışla çalışır ve çıktıları Türkçe üretir.",
  },
  {
    question: "Toplantı sonunda hangi çıktıları alırım?",
    answer:
      "Genel özet, kısa özet, kararlar, aksiyonlar, riskler ve takip maddeleri oluşturulur.",
  },
  {
    question: "Her kullanıcı aynı toplantıyı ekleyebilir mi?",
    answer:
      "Aynı aktif toplantı için tek bir bot oturumu çalışır. Diğer kullanıcılar mevcut oturuma bağlanarak aynı sonuçları görür.",
  },
  {
    question: "Toplantı sahibi onayı gerekiyor mu?",
    answer:
      "Evet. Google Meet güvenlik modeli gereği botun toplantıya alınması toplantı sahibinin onayına bağlıdır.",
  },
  {
    question: "Hangi platformla başlıyor?",
    answer:
      "Meetera ilk aşamada Google Meet odaklı olarak çalışır.",
  },
];

export function LandingFaq() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <section className="mx-auto max-w-6xl px-6 py-20">
      <div className="text-center">
        <p className="text-[12px] font-medium uppercase tracking-widest text-zinc-400">
          Sık sorulan sorular
        </p>
        <h2 className="mt-3 text-[24px] font-bold tracking-tight text-zinc-900">
          Merak edilenler
        </h2>
      </div>

      <div className="mx-auto mt-12 max-w-2xl space-y-2">
        {FAQ_ITEMS.map((item, i) => {
          const isOpen = openIndex === i;
          return (
            <div
              key={i}
              className="rounded-2xl bg-white shadow-sm ring-1 ring-zinc-200/60"
            >
              <button
                onClick={() => setOpenIndex(isOpen ? null : i)}
                className="flex w-full items-center justify-between px-5 py-4 text-left"
              >
                <span className="text-[14px] font-medium text-zinc-800">
                  {item.question}
                </span>
                <span
                  className="ml-4 shrink-0 text-[18px] text-zinc-300 transition-transform duration-200"
                  style={{
                    transform: isOpen ? "rotate(45deg)" : "rotate(0deg)",
                  }}
                >
                  +
                </span>
              </button>
              {isOpen && (
                <div className="px-5 pb-4">
                  <p className="text-[13px] leading-relaxed text-zinc-500">
                    {item.answer}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
