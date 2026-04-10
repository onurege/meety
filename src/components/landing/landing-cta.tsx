import Link from "next/link";

export function LandingCta() {
  return (
    <section className="bg-white">
      <div className="mx-auto max-w-6xl px-6 py-20 text-center">
        <h2 className="text-[24px] font-bold tracking-tight text-zinc-900">
          Her toplantıyı ölçülebilir çıktıya dönüştürün.
        </h2>
        <p className="mt-3 mx-auto max-w-md text-[14px] leading-relaxed text-zinc-400">
          Toplantı notlarını manuel toparlamak yerine, sonuçlara odaklanın.
        </p>
        <div className="mt-8">
          <Link
            href="/auth/signin"
            className="inline-block rounded-xl bg-zinc-900 px-6 py-3 text-[14px] font-medium text-white shadow-sm hover:bg-zinc-800 transition-colors"
          >
            Hemen Başlayın
          </Link>
        </div>
      </div>
    </section>
  );
}
