"use client";

import { HORIZON_LABEL, type HorizonId, type ForecastResult, type Verdict } from "@/lib/forecast";
import { isForecast, useForecast, useOnScreen } from "@/lib/forecastClient";
import { formatPrice } from "@/lib/money";

export const VERDICT_STYLE: Record<Verdict, string> = {
  "Strong buy": "bg-gain/20 text-gain",
  Buy: "bg-gain/10 text-gain",
  Hold: "bg-surface-2 text-muted",
  Sell: "bg-loss/10 text-loss",
  "Strong sell": "bg-loss/20 text-loss",
};

export const pctText = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(Math.abs(x) < 10 ? 1 : 0)}%`;

/** Accuracy line shared by chip and card: how often the 80% range held in back-tests. */
export function accuracyText(f: ForecastResult) {
  const a = f.accuracy;
  if (!a.validated || a.coverage80Pct == null) return "Accuracy: not enough history";
  return `Range accuracy ${a.coverage80Pct.toFixed(0)}% · direction ${a.directionPct?.toFixed(0)}% (${a.samples} tests)`;
}

/** Compact verdict + expected move + target + period. Loads only once the row is on screen. */
export function ForecastChip({ symbol, currency, horizon = "2w", className = "" }: { symbol: string; currency?: string; horizon?: HorizonId; className?: string }) {
  const [ref, seen] = useOnScreen<HTMLSpanElement>();
  const f = useForecast(symbol, horizon, seen);
  return (
    <span ref={ref} className={`inline-flex min-h-6 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs ${className}`}>
      {!f ? (
        <span className="text-faint">{seen ? "Forecasting…" : ""}</span>
      ) : !isForecast(f) ? (
        <span className="text-faint" title={f.error}>No forecast</span>
      ) : (
        <span title={accuracyText(f)} className="inline-flex flex-wrap items-center gap-x-1.5">
          <span className={`rounded px-1.5 py-0.5 font-semibold ${VERDICT_STYLE[f.verdict]}`}>{f.verdict}</span>
          <span className={`num font-semibold ${f.expectedPct >= 0 ? "text-gain" : "text-loss"}`}>{pctText(f.expectedPct)}</span>
          <span className="num text-muted">→ {formatPrice(f.targetPrice, currency)}</span>
          <span className="text-faint">in {HORIZON_LABEL[horizon]}</span>
          <span className="text-faint">· {f.accuracy.coverage80Pct != null ? `${f.accuracy.coverage80Pct.toFixed(0)}% range acc.` : "unvalidated"}</span>
        </span>
      )}
    </span>
  );
}
