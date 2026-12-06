"use client";

import { useState } from "react";
import { LineChart } from "lucide-react";
import { HORIZON_LABEL, type HorizonId } from "@/lib/forecast";
import { isForecast, useForecast } from "@/lib/forecastClient";
import { formatPrice } from "@/lib/money";
import { VERDICT_STYLE, accuracyText, pctText } from "./ForecastChip";

const HORIZONS: HorizonId[] = ["1w", "2w", "1m"];

/** Full forecast for the stock page. Computed only because this page was opened. */
export function ForecastCard({ symbol, currency }: { symbol: string; currency: string }) {
  const [h, setH] = useState<HorizonId>("2w");
  const f = useForecast(symbol, h);
  const a = isForecast(f) ? f.accuracy : null;

  const plot = () => window.dispatchEvent(new CustomEvent("ts:forecast", { detail: { symbol, horizon: h, on: true } }));

  return (
    <section className="card p-4" aria-label="Price forecast">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Price forecast</h2>
        <div className="flex rounded-lg bg-surface-2/70 p-0.5" role="group" aria-label="Forecast period">
          {HORIZONS.map((x) => (
            <button key={x} type="button" aria-pressed={h === x} onClick={() => setH(x)} className={`rounded-md px-2 py-1 text-xs font-semibold ${h === x ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>
              {x === "1w" ? "1W" : x === "2w" ? "2W" : "1M"}
            </button>
          ))}
        </div>
      </div>

      {!f ? (
        <p className="mt-3 text-sm text-faint">Calculating…</p>
      ) : !isForecast(f) ? (
        <p className="mt-3 text-sm text-muted">{f.error}</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className={`rounded px-2 py-1 text-sm font-semibold ${VERDICT_STYLE[f.verdict]}`}>{f.verdict}</span>
            <span className={`num text-2xl font-semibold ${f.expectedPct >= 0 ? "text-gain" : "text-loss"}`}>{pctText(f.expectedPct)}</span>
            <span className="num text-lg">{formatPrice(f.targetPrice, currency)}</span>
            <span className="text-sm text-muted">in {HORIZON_LABEL[h]} · from {formatPrice(f.price, currency)}</span>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            <div><dt className="text-faint">Likely range (80%)</dt><dd className="num">{formatPrice(f.range80[0], currency)} – {formatPrice(f.range80[1], currency)}</dd></div>
            <div><dt className="text-faint">Chance of finishing higher</dt><dd className="num">{(f.probUp * 100).toFixed(0)}%</dd></div>
            <div><dt className="text-faint">Range accuracy (back-test)</dt><dd className="num">{a?.coverage80Pct != null ? `${a.coverage80Pct.toFixed(0)}% (aim 80%)` : "n/a"}</dd></div>
            <div><dt className="text-faint">Direction right (back-test)</dt><dd className="num">{a?.directionPct != null ? `${a.directionPct.toFixed(0)}%` : "n/a"}{a?.naivePct != null ? ` · always-up ${a.naivePct.toFixed(0)}%` : ""}</dd></div>
            <div><dt className="text-faint">Confidence in direction</dt><dd>{f.reliability}</dd></div>
            <div><dt className="text-faint">Yearly volatility</dt><dd className="num">{f.volatilityPct.toFixed(0)}%</dd></div>
          </dl>
          {f.drivers.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-muted">
              {f.drivers.slice(0, 3).map((d) => <li key={d.label}><span className="font-medium text-ink">{d.label}:</span> {d.text}</li>)}
            </ul>
          )}
          <button type="button" onClick={plot} className="tool-btn mt-3"><LineChart className="size-4" aria-hidden /> Show forecast on chart</button>
          <p className="mt-3 text-[11px] leading-relaxed text-faint">
            {accuracyText(f)}. The range is dependable; the direction is only slightly better than a coin flip, so treat the % as a tilt, not a promise. Educational, not advice.
          </p>
        </>
      )}
    </section>
  );
}
