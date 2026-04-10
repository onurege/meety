import Link from "next/link";
import { MeeteraLogo } from "./meetera-logo";

export function LandingHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-zinc-200/50 bg-[#eef2f7]/80 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
        <Link href="/">
          <MeeteraLogo />
        </Link>
        <div className="flex items-center gap-4">
          <Link
            href="/auth/signin"
            className="text-[13px] font-medium text-zinc-500 hover:text-zinc-700 transition-colors"
          >
            Giriş Yap
          </Link>
          <Link
            href="/auth/signin"
            className="rounded-xl bg-zinc-900 px-4 py-2 text-[13px] font-medium text-white shadow-sm hover:bg-zinc-800 transition-colors"
          >
            Hemen Başlayın
          </Link>
        </div>
      </div>
    </header>
  );
}
