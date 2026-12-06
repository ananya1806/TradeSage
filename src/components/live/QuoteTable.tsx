"use client";

import { ForecastChip } from "@/components/forecast/ForecastChip";
import Link from "next/link";
import { CompanyLogo } from "@/components/CompanyLogo";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { useLiveQuotes } from "@/lib/live";
import type { LiveQuote } from "@/lib/liveTypes";
import { formatPct, formatPrice, formatVolume } from "@/lib/money";
import { LivePrice } from "./LivePrice";

export type QuoteRow = { symbol: string; name: string; sub?: string };
type SortKey = "symbol" | "change" | "volume" | "range";

export function QuoteTable({
  rows,
  initial,
  showVolume = true,
  showRange = true,
  removeAction,
  empty = "Nothing to show.",
  forecast = false,
}: {
  rows: QuoteRow[];
  initial?: Record<string, LiveQuote>;
  showVolume?: boolean;
  showRange?: boolean;
  removeAction?: (formData: FormData) => Promise<void>;
  empty?: string;
  /** Show a lazily-loaded price forecast under each row (only rows on screen are requested). */
  forecast?: boolean;
}) {
  const quotes = useLiveQuotes(rows.map((r) => r.symbol), initial);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const val = (r: QuoteRow) => {
      const q = quotes.get(r.symbol);
      if (sort.key === "symbol") return r.symbol;
      if (!q) return -Infinity;
      if (sort.key === "change") return q.cp;
      if (sort.key === "volume") return q.v ?? 0;
      return q.h && q.l && q.h !== q.l ? (q.p - q.l) / (q.h - q.l) : 0.5;
    };
    return [...rows].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [rows, quotes, sort]);

  const header = (key: SortKey, label: string, right = true) => (
    <th className={`th ${right ? "text-right" : ""}`} aria-sort={sort?.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => setSort((s) => (s?.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "symbol" ? 1 : -1 }))} className="inline-flex cursor-pointer items-center gap-1 uppercase hover:text-ink">
        {label}
        {sort?.key === key && (sort.dir === 1 ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
      </button>
    </th>
  );

  if (!rows.length) return <p className="card card-pad text-sm text-muted">{empty}</p>;

  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[560px]">
        <thead className="border-b border-line">
          <tr>
            {header("symbol", "Symbol", false)}
            <th className="th text-right">Price</th>
            {header("change", "Change")}
            {showRange && header("range", "Day range")}
            {showVolume && header("volume", "Volume")}
            {removeAction && <th className="th" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {sorted.map((r) => {
            const q = quotes.get(r.symbol);
            const pos = q?.h && q.l && q.h !== q.l ? ((q.p - q.l) / (q.h - q.l)) * 100 : 50;
            return (
              <tr key={r.symbol} className="transition-colors hover:bg-surface-2/60">
                <td className="td">
                  <Link prefetch={false} href={`/stocks/${encodeURIComponent(r.symbol)}`} className="flex cursor-pointer items-center gap-3">
                    <CompanyLogo symbol={r.symbol} name={r.name} size={32} />
                    <span className="min-w-0">
                      <span className="font-semibold">{r.symbol}</span>
                      <span className="block max-w-[220px] truncate text-xs text-muted">{r.name}{r.sub ? ` · ${r.sub}` : ""}</span>
                      {forecast && q?.src !== "simulated" && <ForecastChip symbol={r.symbol} currency={q?.cur} className="mt-0.5" />}
                    </span>
                  </Link>
                </td>
                <td className="td text-right"><LivePrice symbol={r.symbol} initial={initial?.[r.symbol]} /></td>
                <td className={`td num text-right ${q && q.cp > 0 ? "text-gain" : q && q.cp < 0 ? "text-loss" : "text-muted"}`}>{q ? formatPct(q.cp) : "–"}</td>
                {showRange && (
                  <td className="td">
                    {q?.h && q.l ? (
                      <div className="ml-auto flex w-32 flex-col gap-1">
                        <div className="relative h-1 rounded-full bg-surface-3">
                          <span className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink" style={{ left: `${Math.min(100, Math.max(0, pos))}%` }} />
                        </div>
                        <div className="num flex justify-between text-[10px] text-faint"><span>{formatPrice(q.l)}</span><span>{formatPrice(q.h)}</span></div>
                      </div>
                    ) : (
                      <span className="block text-right text-faint">–</span>
                    )}
                  </td>
                )}
                {showVolume && <td className="td num text-right text-muted">{formatVolume(q?.v)}</td>}
                {removeAction && (
                  <td className="td text-right">
                    <form action={removeAction}>
                      <input type="hidden" name="symbol" value={r.symbol} />
                      <button className="cursor-pointer rounded p-1.5 text-faint hover:bg-surface-2 hover:text-loss" aria-label={`Remove ${r.symbol}`}><Trash2 className="size-4" aria-hidden /></button>
                    </form>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
