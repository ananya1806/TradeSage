"use client";

import { useLiveQuotes } from "@/lib/live";
import { formatPct, formatPrice } from "@/lib/money";

const BOARD = [
  { s: "^GSPC", n: "S&P 500", r: "United States" }, { s: "^IXIC", n: "Nasdaq", r: "United States" }, { s: "^NSEI", n: "Nifty 50", r: "India" },
  { s: "^BSESN", n: "Sensex", r: "India" }, { s: "000001.SS", n: "SSE Composite", r: "China" }, { s: "^HSI", n: "Hang Seng", r: "Hong Kong" },
  { s: "^N225", n: "Nikkei 225", r: "Japan" }, { s: "^FTSE", n: "FTSE 100", r: "United Kingdom" }, { s: "^GDAXI", n: "DAX", r: "Germany" },
  { s: "BTC-USD", n: "Bitcoin", r: "Crypto" }, { s: "EURUSD=X", n: "EUR / USD", r: "Forex" }, { s: "GC=F", n: "Gold", r: "Commodities" },
];

export function MarketBoard() {
  const q = useLiveQuotes(BOARD.map((b) => b.s));
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3 lg:grid-cols-4">
      {BOARD.map((b) => {
        const x = q.get(b.s);
        return (
          <div key={b.s} className="bg-bg p-4 sm:p-5">
            <p className="text-[11px] uppercase tracking-[0.08em] text-faint">{b.r}</p>
            <p className="mt-1 text-sm font-medium">{b.n}</p>
            <p className="num mt-2 text-xl font-semibold tracking-tight">{x ? formatPrice(x.p) : <span className="text-faint">…</span>}</p>
            <p className={`num text-sm ${x && x.cp >= 0 ? "text-gain" : x ? "text-loss" : "text-faint"}`}>{x ? formatPct(x.cp) : "loading"}</p>
          </div>
        );
      })}
    </div>
  );
}
