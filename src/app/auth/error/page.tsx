"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

function AuthErrorContent() {
  const params = useSearchParams();
  const error = params.get("error");

  const message =
    error === "AccessDenied"
      ? "Erişim reddedildi. E-posta alan adınız yetkilendirilmemiş."
      : "Kimlik doğrulama sırasında bir hata oluştu.";

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f8f9fa]">
      <div className="w-full max-w-sm rounded-2xl bg-red-50/50 p-8 text-center ring-1 ring-red-200/60">
        <h1 className="text-lg font-semibold tracking-tight text-red-800">
          Erişim Reddedildi
        </h1>
        <p className="mt-1.5 text-[13px] text-red-600/80">{message}</p>
        <a
          href="/auth/signin"
          className="mt-6 inline-block rounded-xl bg-zinc-900 px-4 py-2.5 text-[13px] font-medium text-white shadow-sm hover:bg-zinc-800 transition-colors"
        >
          Tekrar deneyin
        </a>
      </div>
    </div>
  );
}

export default function AuthErrorPage() {
  return (
    <Suspense>
      <AuthErrorContent />
    </Suspense>
  );
}
