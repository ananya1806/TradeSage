"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { logoutAction } from "@/actions/auth";

type Props = { name: string; email: string; cash: string; isAdmin: boolean };

const LINKS: [string, string][] = [
  ["/dashboard", "Dashboard"],
  ["/screener", "Screener"],
  ["/watchlist", "Watchlist"],
  ["/alerts", "Price alerts"],
  ["/history", "Trade & cash history"],
  ["/lab", "Lab: backtest & time-travel"],
  ["/leaderboard", "Leaderboard"],
  ["/settings", "Settings"],
];

/** Account dropdown that closes on outside click, Escape, or navigation. */
export function AccountMenu({ name, email, cash, isAdmin }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative z-50">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-surface-3 text-sm font-semibold text-ink ring-1 ring-line-strong transition-colors hover:ring-brand/50"
      >
        {name.slice(0, 1).toUpperCase()}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-64 rounded-2xl border border-line-strong bg-surface p-1.5 shadow-2xl shadow-black/70">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-muted">{email}</p>
            <p className="num mt-1 text-xs text-brand md:hidden">{cash}</p>
          </div>
          {LINKS.map(([href, label]) => (
            <Link prefetch={false} key={href} href={href} role="menuitem" className="block cursor-pointer rounded-lg px-3 py-2 text-sm hover:bg-surface-2">
              {label}
            </Link>
          ))}
          {isAdmin && <Link prefetch={false} href="/admin" role="menuitem" className="block cursor-pointer rounded-lg px-3 py-2 text-sm text-brand hover:bg-surface-2">Admin console</Link>}
          <form action={logoutAction}>
            <button role="menuitem" className="w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm text-loss hover:bg-surface-2">Log out</button>
          </form>
        </div>
      )}
    </div>
  );
}
