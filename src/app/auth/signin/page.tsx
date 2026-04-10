"use client";

import { signIn } from "next-auth/react";

export default function SignInPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f8f9fa]">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-zinc-200/60">
        <h1 className="text-lg font-semibold tracking-tight text-zinc-900">
          Meetera
        </h1>
        <p className="mt-1.5 text-[13px] text-zinc-400">
          Devam etmek için giriş yapın
        </p>
        <button
          onClick={() => signIn("google", { callbackUrl: "/meetings" })}
          className="mt-6 w-full rounded-xl bg-zinc-900 px-4 py-2.5 text-[13px] font-medium text-white shadow-sm hover:bg-zinc-800 transition-colors"
        >
          Google ile giriş yap
        </button>
      </div>
    </div>
  );
}
