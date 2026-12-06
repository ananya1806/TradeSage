"use client";

import { useState } from "react";
import { ProChart } from "@/components/chart/ProChart";
import { LiveChange, LivePrice, MarketState } from "@/components/live/LivePrice";

const SYMBOLS = [
  { s: "BTC-USD", n: "Bitcoin", cur: "USD" },
  { s: "^GSPC", n: "S&P 500", cur: "USD" },
  { s: "^NSEI", n: "Nifty 50", cur: "INR" },
  { s: "GC=F", n: "Gold", cur: "USD" },
];

/** The real chart component, on real data, as the hero visual. */
export function HeroChart() {
  const [i, setI] = useState(0);
  const cur = SYMBOLS[i];
  return (
    <div className="card overflow-hidden shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)]">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <div className="flex rounded-lg bg-surface-2/70 p-0.5" role="tablist" aria-label="Preview symbol">
          {SYMBOLS.map((x, j) => (
            <button key={x.s} type="button" role="tab" aria-selected={i === j} onClick={() => setI(j)} className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${i === j ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>
              {x.n}
            </button>
          ))}
        </div>
        <div className="ml-auto text-right">
          <div className="flex items-baseline justify-end gap-2">
            <LivePrice symbol={cur.s} currency={false} className="text-lg font-semibold" />
            <LiveChange symbol={cur.s} className="text-sm" />
          </div>
          <MarketState symbol={cur.s} />
        </div>
      </div>
      <div className="p-2">
        <ProChart key={cur.s} symbol={cur.s} currency={cur.cur} initialTf="1D" initialRange="6M" height={340} compact />
      </div>
    </div>
  );
}
