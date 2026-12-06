"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SearchX } from "lucide-react";

/** Shown inside the app when a page or symbol doesn't exist. Names the symbol so typos are obvious. */
export function SymbolNotFound() {
  const path = usePathname();
  const raw = path.match(/^\/(?:stocks|chart|analyze|financials)\/([^/?#]+)/)?.[1];
  let symbol: string | null = null;
  try {
    symbol = raw ? decodeURIComponent(raw).toUpperCase() : null;
  } catch {
    symbol = null;
  }
  return (
    <div className="mx-auto grid max-w-lg place-items-center py-16 text-center">
      <div>
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-surface-2 text-muted"><SearchX className="size-6" aria-hidden /></span>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight">{symbol ? `We couldn't find “${symbol}”` : "We couldn't find that page"}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {symbol
            ? "No market we can reach lists that symbol. It may be misspelled, delisted, or not a real company. TradeSage only shows and trades instruments that exist."
            : "The page you opened doesn't exist or has moved."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link prefetch={false} href="/screener" className="btn-primary btn-sm">Browse the Screener</Link>
          <Link prefetch={false} href="/dashboard" className="btn-ghost btn-sm">Go to dashboard</Link>
        </div>
        {symbol && <p className="mt-4 text-xs text-faint">Tip: use the search box at the top. It lists real companies, ETFs, crypto and forex pairs as you type.</p>}
      </div>
    </div>
  );
}
