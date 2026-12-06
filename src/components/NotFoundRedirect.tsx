"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LogoMark } from "./Logo";

export function NotFoundRedirect() {
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (path === "/") return; // never bounce the landing page to itself
    const id = setTimeout(() => router.replace("/"), 1200);
    return () => clearTimeout(id);
  }, [path, router]);
  return (
    <main className="grid min-h-dvh place-items-center px-4 text-center">
      <div>
        <div className="flex justify-center"><LogoMark size={40} /></div>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">This page doesn&apos;t exist</h1>
        <p className="mt-2 text-sm text-muted">Taking you to the TradeSage home page…</p>
        <div className="mt-6 flex justify-center gap-2">
          <Link href="/" className="btn-primary btn-sm">Go home</Link>
          <Link href="/login" className="btn-ghost btn-sm">Log in</Link>
        </div>
      </div>
    </main>
  );
}
