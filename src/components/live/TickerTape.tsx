"use client";

import Link from "next/link";
import { useLiveQuotes } from "@/lib/live";
import { formatPct, formatPrice } from "@/lib/money";

export const TAPE = [
  { s: "^GSPC", n: "S&P 500" }, { s: "^IXIC", n: "Nasdaq" }, { s: "^DJI", n: "Dow" }, { s: "^NSEI", n: "Nifty 50" }, { s: "^BSESN", n: "Sensex" },
  { s: "000001.SS", n: "Shanghai" }, { s: "^HSI", n: "Hang Seng" }, { s: "^N225", n: "Nikkei" }, { s: "^FTSE", n: "FTSE" }, { s: "^GDAXI", n: "DAX" },
  { s: "BTC-USD", n: "Bitcoin" }, { s: "ETH-USD", n: "Ethereum" }, { s: "EURUSD=X", n: "EUR/USD" }, { s: "USDINR=X", n: "USD/INR" }, { s: "GC=F", n: "Gold" }, { s: "CL=F", n: "Crude" },
];

export function TickerTape() {
  const quotes = useLiveQuotes(TAPE.map((t) => t.s));
  const items = TAPE.map((t) => {
    const q = quotes.get(t.s);
    return (
      <Link prefetch={false} key={t.s} href={`/stocks/${encodeURIComponent(t.s)}`} className="inline-flex shrink-0 items-center gap-2 px-4 text-xs hover:text-ink">
        <span className="font-medium text-muted">{t.n}</span>
        <span className="num text-ink">{q ? formatPrice(q.p) : "…"}</span>
        {q && <span className={`num ${q.cp >= 0 ? "text-gain" : "text-loss"}`}>{formatPct(q.cp)}</span>}
      </Link>
    );
  });
  return (
    <div className="h-8 overflow-hidden bg-surface" aria-label="Global markets ticker">
      <div className="marquee flex h-8 w-max items-center">
        <div className="flex">{items}</div>
        <div className="flex" aria-hidden>{items}</div>
      </div>
    </div>
  );
}
