"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import type { IdeasResult, Idea } from "@/lib/ideas";
import { formatPct, formatPrice } from "@/lib/money";
import { ForecastChip } from "@/components/forecast/ForecastChip";
import { LiveChange, LivePrice } from "@/components/live/LivePrice";

function IdeaCard({ idea }: { idea: Idea }) {
  const bull = idea.direction === "bullish";
  return (
    <li className="card card-pad flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link prefetch={false} href={`/stocks/${encodeURIComponent(idea.symbol)}`} className="font-semibold hover:text-brand">{idea.symbol}</Link>
          <p className="truncate text-xs text-muted">{idea.name} · {idea.sector}</p>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${bull ? "bg-gain/15 text-gain" : "bg-loss/15 text-loss"}`}>
          {bull ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />} Technicals: {idea.rating}
        </span>
      </div>
      <div className="mt-3 flex items-baseline gap-2"><LivePrice symbol={idea.symbol} className="text-lg font-semibold" /><LiveChange symbol={idea.symbol} className="text-sm" /></div>
      <p className="mt-1 text-xs text-faint">Chart-signal rating (RSI, trend, momentum). The price forecast below is separate.</p>
      <ForecastChip symbol={idea.symbol} className="mt-1.5" />
      <ul className="mt-3 flex-1 space-y-1 text-xs leading-relaxed text-muted">
        {idea.reasons.map((r) => <li key={r} className="flex gap-1.5"><span aria-hidden className="text-faint">·</span>{r}</li>)}
      </ul>
      <Link prefetch={false} href={`/stocks/${encodeURIComponent(idea.symbol)}`} className={`${bull ? "btn-buy" : "btn-ghost"} btn-sm mt-4 w-full`}>{bull ? "Review & buy" : "Review"}</Link>
    </li>
  );
}

export function Ideas({ market }: { market: string }) {
  const [data, setData] = useState<IdeasResult | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(false);
    fetch(`/api/ideas?m=${market}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: IdeasResult) => !cancelled && setData(d))
      .catch(() => !cancelled && setError(true));
    return () => { cancelled = true; };
  }, [market]);

  if (error) return <p className="card card-pad text-sm text-loss">Could not scan this market right now. Try again in a minute.</p>;
  if (!data) return <div className="grid gap-3 md:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton h-56" />)}</div>;
  return (
    <div className="space-y-6">
      <div className="card card-pad flex flex-wrap items-center gap-x-8 gap-y-3">
        <div>
          <p className="label">Market breadth</p>
          <p className={`num text-2xl font-semibold ${data.breadthPct >= 50 ? "text-gain" : "text-loss"}`}>{data.breadthPct.toFixed(0)}% bullish</p>
        </div>
        <div className="min-w-48 flex-1">
          <div className="flex h-2 overflow-hidden rounded-full" aria-hidden><span className="bg-gain" style={{ flex: data.breadthPct }} /><span className="bg-loss" style={{ flex: 100 - data.breadthPct }} /></div>
          <p className="mt-1.5 text-xs text-muted">{data.scanned} instruments scanned {new Date(data.generatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })} · {data.source === "live" ? "live data" : "simulated data"} · refreshed hourly</p>
        </div>
      </div>
      <section aria-labelledby="bull">
        <h2 id="bull" className="mb-3 font-semibold">Strongest bullish setups</h2>
        {data.bullish.length ? <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{data.bullish.map((i) => <IdeaCard key={i.symbol} idea={i} />)}</ul> : <p className="text-sm text-muted">No strong bullish setups right now.</p>}
      </section>
      <section aria-labelledby="bear">
        <h2 id="bear" className="mb-3 font-semibold">Weakest charts (avoid or review holdings)</h2>
        {data.bearish.length ? <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{data.bearish.map((i) => <IdeaCard key={i.symbol} idea={i} />)}</ul> : <p className="text-sm text-muted">No strong bearish setups right now.</p>}
      </section>
      <p className="text-xs text-faint">Ideas are generated mechanically from price history (trend, momentum, oscillators) for learning. They are not recommendations; past patterns often fail. Short selling isn&apos;t supported, so bearish ideas are for avoiding or reviewing positions.</p>
    </div>
  );
}
