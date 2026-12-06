"use client";

import { useMemo, useState } from "react";
import { Info, RotateCcw } from "lucide-react";
import { defaultAssumptions, scenarioAssumptions, dcfPerShare, valuate, type Assumptions, type ValuationInputs, type Verdict } from "@/lib/valuation";
import type { LiveQuote } from "@/lib/liveTypes";
import { useLiveQuote } from "@/lib/live";
import { formatPrice, formatVolume } from "@/lib/money";

const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const signed = (x: number, d = 0) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(d)}%`;

const VERDICT_TONE: Record<Verdict, string> = {
  "Significantly undervalued": "bg-gain/15 text-gain",
  Undervalued: "bg-gain/10 text-gain",
  "Fairly valued": "bg-surface-2 text-ink",
  Overvalued: "bg-loss/10 text-loss",
  "Significantly overvalued": "bg-loss/15 text-loss",
};

function Slider({ label, hint, value, min, max, step, onChange, reference }: { label: string; hint: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; reference: number }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-xs">
        <span className="font-medium text-ink">{label}</span>
        <span className="num font-semibold text-brand">{pct(value)}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full cursor-pointer accent-[#5eead4]" aria-label={label} />
      <span className="flex justify-between text-[10px] text-faint"><span>{pct(min, 0)}</span><span>default {pct(reference)}</span><span>{pct(max, 0)}</span></span>
      <span className="mt-1 block text-[11px] leading-snug text-muted">{hint}</span>
    </label>
  );
}

/** Fair-value estimate with editable assumptions, scenarios, a sensitivity grid and a reverse DCF. */
export function ValuationPanel({ symbol, initial, inputs }: { symbol: string; initial: LiveQuote; inputs: Omit<ValuationInputs, "price" | "currency">; }) {
  const live = useLiveQuote(symbol, initial);
  const price = live?.p ?? initial.p;
  const full: ValuationInputs = useMemo(() => ({ ...inputs, price: Number(price.toPrecision(6)), currency: initial.cur }), [inputs, price, initial.cur]);
  const defaults = useMemo(() => defaultAssumptions(full), [full]);
  const [custom, setCustom] = useState<Assumptions | null>(null);
  const a = custom ?? defaults;
  const r = useMemo(() => valuate(full, a), [full, a]);
  const money = (v: number) => formatPrice(v, initial.cur);
  const edit = (patch: Partial<Assumptions>) => setCustom({ ...a, ...patch });
  const scen = scenarioAssumptions(a);
  const dcfScen = inputs.freeCashFlow && inputs.sharesOutstanding ? (["bear", "base", "bull"] as const).map((k) => ({ key: k, a: scen[k], value: dcfPerShare(inputs.freeCashFlow!, inputs.sharesOutstanding!, scen[k]) })) : [];

  if (!r.fair) {
    return (
      <section className="card card-pad space-y-3" aria-label="Valuation">
        <h2 className="text-sm font-semibold">Fair value</h2>
        <p className="text-sm text-muted">There isn&apos;t enough reliable data to estimate a fair value for {symbol}. The free data source is missing what the models need.</p>
        <ul className="list-disc space-y-1 pl-4 text-xs text-muted">{r.skipped.map((s) => <li key={s.id}>{s.reason}</li>)}</ul>
      </section>
    );
  }

  const lo = Math.min(r.fair.low, price) * 0.9;
  const hi = Math.max(r.fair.high, price) * 1.1;
  const at = (v: number) => `${Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100))}%`;
  const gap = r.gapPct ?? 0;
  const dcf = r.dcf;

  return (
    <div className="space-y-4">
      <section className="card card-pad" aria-label="Valuation summary">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="label">Estimated fair value</p>
            <p className="num mt-1 text-3xl font-semibold tracking-tight">{money(r.fair.base)}</p>
            <p className="num mt-0.5 text-sm text-muted">Range {money(r.fair.low)} – {money(r.fair.high)} · price {money(price)}</p>
          </div>
          <div className="text-right">
            {r.verdict && <span className={`inline-block rounded-lg px-3 py-1.5 text-sm font-semibold ${VERDICT_TONE[r.verdict]}`}>{r.verdict}</span>}
            <p className="num mt-1.5 text-sm text-muted">Fair value is <span className={gap >= 0 ? "text-gain" : "text-loss"}>{signed(gap, 0)}</span> versus the price</p>
            <p className="mt-0.5 text-xs text-faint">Confidence: {r.confidence}{r.confidence === "Low" ? " (treat as inconclusive)" : ""}</p>
          </div>
        </div>

        <div className="mt-10 pb-8">
          <div className="relative h-3 rounded-full bg-surface-2">
            <div className="absolute inset-y-0 rounded-full bg-brand/25" style={{ left: at(r.fair.low), width: `calc(${at(r.fair.high)} - ${at(r.fair.low)})` }} />
            <div className="absolute -inset-y-1 w-0.5 bg-brand" style={{ left: at(r.fair.base) }}><span className="num absolute top-5 -translate-x-1/2 whitespace-nowrap text-[11px] text-brand">Fair {money(r.fair.base)}</span></div>
            <div className="absolute -inset-y-2 w-0.5 bg-ink" style={{ left: at(price) }}><span className="num absolute -top-5 -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold">Price {money(price)}</span></div>
          </div>
        </div>
        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-faint"><Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> This is an estimate built from public figures and the assumptions below. It is not the &quot;real&quot; value, and markets can stay above or below it for years. TradeSage is a simulator, not a financial advisor.</p>
      </section>

      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <section className="card card-pad space-y-5" aria-label="Assumptions">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Your assumptions</h2>
            {custom && <button type="button" onClick={() => setCustom(null)} className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-muted hover:text-ink"><RotateCcw className="size-3" aria-hidden /> Reset</button>}
          </div>
          <Slider label="Cash-flow growth, years 1–5" hint="How fast free cash flow grows at first. It fades toward the long-run rate by year 10." value={a.growth} min={-0.05} max={0.3} step={0.005} onChange={(v) => edit({ growth: v })} reference={defaults.growth} />
          <Slider label="Discount rate" hint="The return you require. Higher means future cash is worth less today." value={a.discount} min={0.06} max={0.18} step={0.0025} onChange={(v) => edit({ discount: v })} reference={defaults.discount} />
          <Slider label="Long-run growth" hint="Growth after year 10, forever. Should not exceed the economy's growth." value={a.terminal} min={0} max={0.05} step={0.0025} onChange={(v) => edit({ terminal: v })} reference={defaults.terminal} />
          {a.discount - a.terminal < 0.01 && <p role="alert" className="text-xs text-loss">The discount rate must be at least 1 point above long-run growth.</p>}
        </section>

        <section className="card overflow-hidden" aria-label="Methods">
          <h2 className="px-4 pt-4 text-sm font-semibold">How the estimate is built</h2>
          <div className="overflow-x-auto">
            <table className="mt-2 w-full text-sm">
              <thead><tr><th className="th">Method</th><th className="th text-right">Low</th><th className="th text-right">Base</th><th className="th text-right">High</th><th className="th text-right">Base vs price</th></tr></thead>
              <tbody>
                {r.methods.map((m) => (
                  <tr key={m.id} className="border-t border-line align-top">
                    <td className="td whitespace-normal"><span className="font-medium">{m.name}</span><span className="mt-0.5 block text-[11px] leading-snug text-muted">{m.note}</span></td>
                    <td className="td num text-right">{money(m.low)}</td>
                    <td className="td num text-right font-semibold">{money(m.base)}</td>
                    <td className="td num text-right">{money(m.high)}</td>
                    <td className={`td num text-right ${m.base >= price ? "text-gain" : "text-loss"}`}>{signed((m.base / price - 1) * 100)}</td>
                  </tr>
                ))}
                {r.analystTarget != null && (
                  <tr className="border-t border-line">
                    <td className="td whitespace-normal"><span className="font-medium">Analyst average target</span><span className="mt-0.5 block text-[11px] text-muted">Opinion of covering analysts, shown for reference only (not part of the estimate).</span></td>
                    <td className="td" /><td className="td num text-right font-semibold">{money(r.analystTarget)}</td><td className="td" />
                    <td className={`td num text-right ${r.analystTarget >= price ? "text-gain" : "text-loss"}`}>{signed((r.analystTarget / price - 1) * 100)}</td>
                  </tr>
                )}
                <tr className="border-t border-line bg-surface-2/40">
                  <td className="td font-semibold">Combined (median)</td>
                  <td className="td num text-right">{money(r.fair.low)}</td><td className="td num text-right font-semibold text-brand">{money(r.fair.base)}</td><td className="td num text-right">{money(r.fair.high)}</td>
                  <td className={`td num text-right font-semibold ${gap >= 0 ? "text-gain" : "text-loss"}`}>{signed(gap)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {r.skipped.length > 0 && <ul className="space-y-1 border-t border-line px-4 py-3 text-[11px] leading-snug text-muted">{r.skipped.map((s) => <li key={s.id}>Not used: {s.reason}</li>)}</ul>}
        </section>
      </div>

      {dcfScen.length > 0 && (
        <section className="card card-pad" aria-label="Scenario analysis">
          <h2 className="text-sm font-semibold">Scenario analysis (cash-flow model)</h2>
          <p className="mt-1 text-xs text-muted">Three consistent stories for the same company. The bear case assumes slower growth, a higher required return and weaker long-run growth; the bull case the opposite.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {dcfScen.map((s) => {
              const v = s.value;
              const g = v == null ? null : (v / price - 1) * 100;
              const tone = s.key === "bear" ? "border-loss/30" : s.key === "bull" ? "border-gain/30" : "border-line-strong";
              return (
                <div key={s.key} className={`rounded-xl border bg-surface-2/40 p-3 ${tone}`}>
                  <p className="label capitalize">{s.key} case</p>
                  <p className="num mt-1 text-xl font-semibold">{v == null ? "–" : money(v)}</p>
                  <p className={`num text-xs ${g == null ? "text-muted" : g >= 0 ? "text-gain" : "text-loss"}`}>{g == null ? "" : `${signed(g)} vs price`}</p>
                  <dl className="mt-2 space-y-0.5 text-[11px] text-muted">
                    <div className="flex justify-between"><dt>Growth (yrs 1–5)</dt><dd className="num text-ink">{pct(s.a.growth)}</dd></div>
                    <div className="flex justify-between"><dt>Discount rate</dt><dd className="num text-ink">{pct(s.a.discount)}</dd></div>
                    <div className="flex justify-between"><dt>Long-run growth</dt><dd className="num text-ink">{pct(s.a.terminal)}</dd></div>
                  </dl>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {dcf && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="card card-pad" aria-label="Sensitivity analysis">
            <h2 className="text-sm font-semibold">Sensitivity analysis</h2>
            <p className="mt-1 text-xs text-muted">Value per share as the discount rate (rows) and long-run growth (columns) change. Green is at least 15% above the price, red at least 15% below.</p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-center text-xs">
                <thead>
                  <tr><th className="p-1.5 text-left text-[10px] font-normal text-faint">Discount ↓ / Growth →</th>{dcf.sensitivity.terminals.map((t) => <th key={t} className="num p-1.5 font-medium text-muted">{pct(t)}</th>)}</tr>
                </thead>
                <tbody>
                  {dcf.sensitivity.cells.map((row, ri) => (
                    <tr key={ri}>
                      <th className="num p-1.5 text-left font-medium text-muted">{pct(dcf.sensitivity.discounts[ri])}</th>
                      {row.map((v, ci) => {
                        const centre = ri === 2 && ci === 2;
                        const cls = v == null ? "text-faint" : v >= price * 1.15 ? "bg-gain/15 text-gain" : v <= price * 0.85 ? "bg-loss/15 text-loss" : "bg-surface-2 text-ink";
                        return <td key={ci} className={`num rounded-md p-1.5 ${cls} ${centre ? "ring-1 ring-brand" : ""}`}>{v == null ? "–" : money(v)}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card card-pad" aria-label="Reverse DCF">
            <h2 className="text-sm font-semibold">What the price already assumes</h2>
            {dcf.impliedGrowth == null ? (
              <p className="mt-2 text-sm text-muted">No growth rate between −30% and +60% a year reproduces the current price with these assumptions.</p>
            ) : (
              <>
                <p className="num mt-2 text-3xl font-semibold tracking-tight">{pct(dcf.impliedGrowth)}<span className="ml-1 text-sm font-normal text-muted">a year</span></p>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  At {money(price)}, the market is pricing in about {pct(dcf.impliedGrowth)} annual cash-flow growth for five years (with your discount rate and long-run growth). Our default is {pct(defaults.growth)}.{" "}
                  {dcf.impliedGrowth > a.growth + 0.03 ? "The price asks for more growth than the base case, which leaves little room for disappointment." : dcf.impliedGrowth < a.growth - 0.03 ? "The price needs less growth than the base case, which gives some cushion." : "The price and the base case roughly agree."}
                </p>
              </>
            )}
            <details className="mt-3 text-xs">
              <summary className="cursor-pointer font-medium text-brand">Show the cash-flow forecast</summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-right">
                  <thead><tr><th className="th text-left">Year</th><th className="th">Growth</th><th className="th">Cash flow</th><th className="th">Today&apos;s value</th></tr></thead>
                  <tbody>
                    {dcf.projection.map((p) => <tr key={p.year} className="border-t border-line"><td className="td text-left">{p.year}</td><td className="td num">{pct(p.growth)}</td><td className="td num">{formatVolume(p.fcf)}</td><td className="td num">{formatVolume(p.pv)}</td></tr>)}
                    <tr className="border-t border-line"><td className="td text-left" colSpan={3}>Value beyond year 10, discounted</td><td className="td num">{formatVolume(dcf.terminalPv)}</td></tr>
                  </tbody>
                </table>
              </div>
            </details>
          </section>
        </div>
      )}
    </div>
  );
}
