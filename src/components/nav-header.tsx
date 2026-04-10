"use client";

/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { signOut, useSession } from "next-auth/react";

export function NavHeader() {
  const { data: session } = useSession();

  return (
    <header className="border-b border-zinc-200/80 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-3.5">
        <Link href="/meetings">
          <img
            src="/meetera-logo.png"
            alt="Meetera"
            className="h-6 w-auto"
          />
        </Link>
        <div className="flex items-center gap-4">
          {session?.user?.email && (
            <span className="text-[13px] text-zinc-400">
              {session.user.email}
            </span>
          )}
          <button
            onClick={() => signOut({ callbackUrl: "/" })}
            className="text-[13px] text-zinc-400 hover:text-zinc-600 transition-colors"
          >
            Çıkış
          </button>
        </div>
      </div>
    </header>
  );
}
