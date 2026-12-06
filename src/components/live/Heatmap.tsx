"use client";

import Link from "next/link";
import { useLiveQuotes } from "@/lib/live";
import { formatPct } from "@/lib/money";

function color(cp: number | undefined) {
  if (cp == null) return "rgba(148,163,184,0.08)";
  const a = Math.min(1, Math.abs(cp) / 3) * 0.75 + 0.12;
  return cp >= 0 ? `rgba(34,197,94,${a})` : `rgba(244,63,94,${a})`;
}

/** Equal-size tiles coloured by today's move (TradingView/Finviz style, without market-cap sizing). */
export function Heatmap({ rows }: { rows: { symbol: string; name: string; sector: string }[] }) {
  const quotes = useLiveQuotes(rows.map((r) => r.symbol));
  const sectors = [...new Set(rows.map((r) => r.sector))];
  return (
    <div className="space-y-3">
      {sectors.map((sector) => (
        <div key={sector}>
          <p className="label mb-1.5">{sector}</p>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-1.5">
            {rows.filter((r) => r.sector === sector).map((r) => {
              const q = quotes.get(r.symbol);
              return (
                <Link prefetch={false} key={r.symbol} href={`/stocks/${encodeURIComponent(r.symbol)}`} title={r.name} className="flex h-16 cursor-pointer flex-col items-center justify-center rounded-lg text-center transition-[filter] hover:brightness-125" style={{ background: color(q?.cp) }}>
                  <span className="max-w-full truncate px-1 text-xs font-semibold">{r.symbol.replace(/\.(NS|SS|SZ|HK|T|L|DE|PA|AS|SW|CO|TO|AX|KS)$/, "")}</span>
                  <span className="num text-[11px] text-ink/90">{q ? formatPct(q.cp) : "…"}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Movers({ rows }: { rows: { symbol: string; name: string }[] }) {
  const quotes = useLiveQuotes(rows.map((r) => r.symbol));
  const withQ = rows.map((r) => ({ ...r, q: quotes.get(r.symbol) })).filter((r) => r.q);
  const sorted = [...withQ].sort((a, b) => b.q!.cp - a.q!.cp);
  const list = (items: typeof sorted, title: string) => (
    <div className="card card-pad">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {items.length === 0 ? <p className="text-sm text-muted">Loading…</p> : (
        <ul className="divide-y divide-line">
          {items.map((r) => (
            <li key={r.symbol}>
              <Link prefetch={false} href={`/stocks/${encodeURIComponent(r.symbol)}`} className="flex cursor-pointer items-center justify-between gap-3 py-2 text-sm hover:text-brand">
                <span className="min-w-0"><span className="font-medium">{r.symbol}</span><span className="block truncate text-xs text-muted">{r.name}</span></span>
                <span className={`num shrink-0 ${r.q!.cp >= 0 ? "text-gain" : "text-loss"}`}>{formatPct(r.q!.cp)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {list(sorted.slice(0, 5), "Top gainers")}
      {list(sorted.slice(-5).reverse(), "Top losers")}
    </div>
  );
}
