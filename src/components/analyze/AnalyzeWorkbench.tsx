"use client";

import { useActionState, useId, useMemo, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { ValuationPanel } from "./ValuationPanel";
import type { ValuationInputs } from "@/lib/valuation";
import { HORIZONS, analyzeHorizon, analyzeOption, barVolatility, strikeLadder, type HorizonId, type OptionKind } from "@/lib/analysis";
import type { Candle } from "@/lib/market/types";
import type { LiveQuote } from "@/lib/liveTypes";
import { useLiveQuote } from "@/lib/live";
import { formatPrice, formatSignedMoney } from "@/lib/money";
import { tone } from "@/lib/ui";
import { horizonNarrativeAction } from "@/actions/analyze";

type Tab = HorizonId | "options" | "valuation";

const RISK_FREE: Record<string, number> = { USD: 4.3, INR: 6.5, EUR: 2.5, GBP: 4.5, JPY: 0.5, CNY: 1.8, HKD: 4, CAD: 3, AUD: 4.1, CHF: 1, SGD: 3, BRL: 11, KRW: 3, ZAR: 7.5, TWD: 1.5 };
const pct = (x: number, d = 1) => `${x >= 0 ? "+" : ""}${x.toFixed(d)}%`;
const prob = (p: number) => `${Math.round(p * 100)}%`;

export function AnalyzeWorkbench(props: {
  symbol: string;
  currency: string;
  crypto: boolean;
  initial: LiveQuote;
  daily: Candle[];
  intraday: Candle[];
  weekly: Candle[];
  held: number;
  fractional: boolean;
  /** Fundamentals for the valuation tab; null when the free data source had none. */
  valuation: Omit<ValuationInputs, "price" | "currency"> | null;
  initialTab?: Tab;
}) {
  const price = useLiveQuote(props.symbol, props.initial)?.p ?? props.initial.p;
  const [tab, setTab] = useState<Tab>(props.initialTab ?? "short");
  const [customDays, setCustomDays] = useState("30");
  const [side, setSide] = useState<"long" | "short">("long");
  const [qty, setQty] = useState(String(props.held > 0 ? props.held : props.fractional ? 1 : 10));
  const [narrativeState, narrativeAction, thinking] = useActionState(horizonNarrativeAction, null);

  const days = tab === "custom" ? Math.min(1825, Math.max(1, Number(customDays) || 1)) : tab === "options" || tab === "valuation" ? 30 : HORIZONS[tab].days;
  const label = tab === "custom" ? `${days} days` : tab === "options" ? "Options" : tab === "valuation" ? "Valuation" : HORIZONS[tab].label;
  const quantity = (Number(qty) || 0) * (side === "short" ? -1 : 1);
  const levelBars = tab === "intraday" ? props.intraday : tab === "long" || days > 120 ? props.weekly : props.daily;
  // Rounded so the heavy maths only reruns when the price moves meaningfully.
  const priceKey = Number(price.toPrecision(5));
  const a = useMemo(
    () => (tab === "options" || tab === "valuation" ? null : analyzeHorizon(props.daily, levelBars, priceKey, days, quantity, props.crypto)),
    [tab, props.daily, levelBars, priceKey, days, quantity, props.crypto],
  );
  const histVol = useMemo(() => barVolatility(props.daily.map((c) => c.close)) * Math.sqrt(props.crypto ? 365 : 252), [props.daily, props.crypto]);

  const tabs: [Tab, string, string][] = [
    ["intraday", "Intraday", "Today"],
    ["short", "Short term", "~2 weeks"],
    ["long", "Long term", "1 year"],
    ["custom", "Custom", "Pick days"],
    ["options", "Options", "Calls & puts"],
    ["valuation", "Valuation", "Fair value"],
  ];

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6" role="tablist" aria-label="Horizon">
        {tabs.map(([id, title, sub]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${tab === id ? "border-brand/60 bg-brand/10" : "border-line bg-surface hover:border-line-strong"}`}>
            <span className="block text-sm font-semibold">{title}</span>
            <span className="block text-xs text-muted">{sub}</span>
          </button>
        ))}
      </div>

      {tab === "valuation" ? (
        props.valuation ? (
          <ValuationPanel symbol={props.symbol} initial={props.initial} inputs={props.valuation} />
        ) : (
          <div className="card card-pad text-sm text-muted">Fundamentals aren&apos;t available for {props.symbol} from the free data source, so a fair value can&apos;t be estimated. This is common for indices, currencies, crypto and some smaller listings.</div>
        )
      ) : tab === "options" ? (
        <OptionsLab symbol={props.symbol} currency={props.currency} spot={price} histVol={histVol} />
      ) : (
        <>
          <div className="card card-pad flex flex-wrap items-end gap-3">
            {tab === "custom" && (
              <label className="text-xs text-muted">
                Holding period (days)
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <input inputMode="numeric" value={customDays} onChange={(e) => setCustomDays(e.target.value.replace(/\D/g, "").slice(0, 4))} className="input num h-10 w-24 text-sm" />
                  {[3, 7, 30, 90, 180, 730].map((d) => (
                    <button key={d} type="button" onClick={() => setCustomDays(String(d))} className={`h-10 rounded-lg border px-2.5 text-xs font-semibold ${Number(customDays) === d ? "border-brand/60 text-brand" : "border-line text-muted hover:text-ink"}`}>{d < 365 ? `${d}d` : `${d / 365}y`}</button>
                  ))}
                </div>
              </label>
            )}
            <div className="text-xs text-muted">
              Position
              <div className="mt-1 flex rounded-lg bg-surface-2/70 p-0.5">
                {(["long", "short"] as const).map((s) => (
                  <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={`h-9 rounded-md px-3 text-sm font-semibold capitalize ${side === s ? (s === "long" ? "bg-gain text-[#03140a]" : "bg-loss text-white") : "text-muted"}`}>{s}</button>
                ))}
              </div>
            </div>
            <label className="text-xs text-muted">
              Quantity
              <input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ""))} className="input num mt-1 h-10 w-28 text-sm" />
            </label>
            <p className="ml-auto text-xs text-faint">{tab === "custom" ? `${days} calendar days` : HORIZONS[tab].note}</p>
          </div>

          {!a ? (
            <div className="card card-pad text-sm text-muted">Not enough price history to analyse this symbol yet.</div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <Tile label="Model view" value={<span className={a.stance === "bullish" ? "text-gain" : a.stance === "bearish" ? "text-loss" : "text-ink"}>{a.stance[0].toUpperCase() + a.stance.slice(1)}</span>} sub={`Technicals: ${a.signals.rating}`} />
                <Tile label="Chance it ends higher" value={prob(a.probUp)} sub={`Median ${pct(a.medianPct)}`} />
                <Tile label="Typical range (68%)" value={`±${(((a.range68[1] - a.range68[0]) / 2 / a.price) * 100).toFixed(1)}%`} sub={`${formatPrice(a.range68[0], props.currency)} – ${formatPrice(a.range68[1], props.currency)}`} />
                <Tile label="Volatility" value={`${a.volAnnualPct.toFixed(0)}%/yr`} sub={`ATR ${a.signals.atrPct.toFixed(1)}% a day`} />
              </div>

              <section className="card card-pad">
                <h2 className="text-sm font-semibold">Price bandwidth over {label.toLowerCase()}</h2>
                <Bandwidth a={a} currency={props.currency} />
              </section>

              <section className="card overflow-hidden">
                <h2 className="px-4 pt-4 text-sm font-semibold">Scenarios for {Math.abs(quantity)} units {side}</h2>
                <div className="overflow-x-auto">
                  <table className="mt-2 w-full text-sm">
                    <thead><tr><th className="th">Scenario</th><th className="th text-right">Price</th><th className="th text-right">Move</th><th className="th text-right">Your P&amp;L</th><th className="th text-right">Odds</th></tr></thead>
                    <tbody>
                      {a.scenarios.map((s) => (
                        <tr key={s.label} className="border-t border-line">
                          <td className="td">{s.label}</td>
                          <td className="td num text-right">{formatPrice(s.price, props.currency)}</td>
                          <td className={`td num text-right ${tone(s.pct)}`}>{pct(s.pct)}</td>
                          <td className={`td num text-right font-semibold ${tone(s.pnl)}`}>{formatSignedMoney(Math.round(s.pnl * 100), props.currency)}</td>
                          <td className="td text-right text-muted">{s.probability === 0.5 ? "midpoint" : "1 in 10"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <div className="grid gap-4 lg:grid-cols-2">
                <section className="card card-pad">
                  <h2 className="text-sm font-semibold">Chance of reaching key levels</h2>
                  {a.targets.length === 0 ? <p className="mt-2 text-sm text-muted">No clear support or resistance in this window.</p> : (
                    <ul className="mt-3 space-y-2.5">
                      {a.targets.map((t) => (
                        <li key={t.label} className="text-sm">
                          <div className="flex justify-between"><span>{t.label} <span className="num text-muted">{formatPrice(t.price, props.currency)} ({pct((t.price / a.price - 1) * 100)})</span></span><span className="num font-semibold">{prob(t.touch)}</span></div>
                          <div className="mt-1 h-1.5 rounded-full bg-surface-2"><div className={`h-full rounded-full ${t.price > a.price ? "bg-gain" : "bg-loss"}`} style={{ width: `${Math.round(t.touch * 100)}%` }} /></div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section className="card card-pad">
                  <h2 className="text-sm font-semibold">Why</h2>
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-muted">{a.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                </section>
              </div>

              <section className="card card-pad">
                <form action={narrativeAction} className="flex flex-wrap items-center gap-3">
                  <input type="hidden" name="symbol" value={props.symbol} />
                  <input type="hidden" name="days" value={days} />
                  <input type="hidden" name="label" value={label} />
                  <div className="min-w-0 flex-1">
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold"><Sparkles className="size-4 text-brand" aria-hidden /> AI analyst view</h2>
                    <p className="text-xs text-muted">Combines these statistics with recent news, fundamentals and shareholding.</p>
                  </div>
                  <button disabled={thinking} className="btn-primary h-10 text-sm">{thinking ? <><Loader2 className="size-4 animate-spin" aria-hidden /> Analysing…</> : `Analyse ${label.toLowerCase()}`}</button>
                </form>
                {narrativeState?.error && <p role="alert" className="mt-3 text-sm text-loss">{narrativeState.error}</p>}
                {narrativeState?.narrative && (
                  <div className="mt-4 space-y-3 text-sm">
                    {narrativeState.days !== days && <p className="text-xs text-amber-400">This view was generated for a {narrativeState.days}-day horizon. Run it again for the current one.</p>}
                    <p><span className={`mr-2 rounded px-1.5 py-0.5 text-xs font-bold uppercase ${narrativeState.narrative.verdict === "bullish" ? "bg-gain/15 text-gain" : narrativeState.narrative.verdict === "bearish" ? "bg-loss/15 text-loss" : "bg-surface-2 text-muted"}`}>{narrativeState.narrative.verdict}</span>{narrativeState.narrative.summary}</p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div><p className="label mb-1">Drivers</p><ul className="list-disc space-y-1 pl-4 text-muted">{narrativeState.narrative.drivers.map((d) => <li key={d}>{d}</li>)}</ul></div>
                      <div><p className="label mb-1">Risks</p><ul className="list-disc space-y-1 pl-4 text-muted">{narrativeState.narrative.risks.map((d) => <li key={d}>{d}</li>)}</ul></div>
                    </div>
                    <p className="rounded-lg bg-surface-2/60 p-3 text-muted"><span className="font-semibold text-ink">Example plan: </span>{narrativeState.narrative.plan}</p>
                    <p className="text-[11px] text-faint">{narrativeState.narrative.generatedByAi ? "AI-generated content can be wrong. " : "The AI service is unavailable right now, so this is a summary of the numbers above. "}TradeSage is a simulator, not a financial advisor.</p>
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="card card-pad">
      <p className="label">{label}</p>
      <p className="num mt-1 text-xl font-semibold">{value}</p>
      {sub && <p className="num mt-0.5 truncate text-xs text-muted">{sub}</p>}
    </div>
  );
}

/** 95% band (outer), 68% band (inner), current price and nearby levels on one scale. */
function Bandwidth({ a, currency }: { a: NonNullable<ReturnType<typeof analyzeHorizon>>; currency: string }) {
  // Only draw levels near the 95% band, so one distant level can't squash the scale.
  const span = a.range95[1] - a.range95[0];
  const near = (l: { price: number }) => l.price > a.range95[0] - span * 0.25 && l.price < a.range95[1] + span * 0.25;
  const supports = a.levels.supports.filter(near);
  const resistances = a.levels.resistances.filter(near);
  const levels = [...supports, ...resistances].map((l) => l.price);
  const lo = Math.min(a.range95[0], ...levels) - span * 0.04;
  const hi = Math.max(a.range95[1], ...levels) + span * 0.04;
  const x = (p: number) => `${((p - lo) / (hi - lo)) * 100}%`;
  const w = (p1: number, p2: number) => `${((p2 - p1) / (hi - lo)) * 100}%`;
  return (
    <div className="mt-8">
      <div className="relative h-8">
        <div className="absolute inset-y-0 rounded-md bg-brand/10" style={{ left: x(a.range95[0]), width: w(a.range95[0], a.range95[1]) }} />
        <div className="absolute inset-y-1 rounded bg-brand/25" style={{ left: x(a.range68[0]), width: w(a.range68[0], a.range68[1]) }} />
        {supports.map((l) => <div key={`s${l.price}`} title={`Support ${l.price}`} className="absolute -inset-y-1 w-0.5 bg-loss/70" style={{ left: x(l.price) }} />)}
        {resistances.map((l) => <div key={`r${l.price}`} title={`Resistance ${l.price}`} className="absolute -inset-y-1 w-0.5 bg-gain/70" style={{ left: x(l.price) }} />)}
        <div className="absolute -inset-y-3 w-0.5 bg-ink" style={{ left: x(a.price) }}>
          <span className="num absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs font-semibold">{formatPrice(a.price, currency)}</span>
        </div>
        {([[a.range95[0], "95% low"], [a.range68[0], "68% low"], [a.range68[1], "68% high"], [a.range95[1], "95% high"]] as const).map(([p, t], i) => (
          <span key={t} className={`num absolute ${i % 2 ? "top-10" : "top-[3.75rem]"} -translate-x-1/2 whitespace-nowrap text-[11px] text-muted`} style={{ left: x(p) }}>
            {t}<br /><span className="text-ink">{formatPrice(p, currency)}</span>
          </span>
        ))}
      </div>
      <p className="mt-16 text-xs text-faint">Light band: 95% of outcomes. Dark band: 68%. <span className="text-gain">Green</span> ticks are resistance, <span className="text-loss">red</span> are support. Based on a lognormal model of recent volatility.</p>
    </div>
  );
}

function OptionsLab({ symbol, currency, spot, histVol }: { symbol: string; currency: string; spot: number; histVol: number }) {
  const ladder = useMemo(() => strikeLadder(spot, 13), [spot]);
  const [kind, setKind] = useState<OptionKind>("call");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [strike, setStrike] = useState(String(ladder[6] ?? Math.round(spot)));
  const [days, setDays] = useState("30");
  const [iv, setIv] = useState((histVol * 100).toFixed(1));
  const [rate, setRate] = useState(String(RISK_FREE[currency] ?? 3));
  const [contracts, setContracts] = useState("1");
  const [multiplier, setMultiplier] = useState(currency === "USD" ? "100" : "1");
  const [premium, setPremium] = useState("");

  const r = useMemo(
    () =>
      analyzeOption({
        kind,
        side,
        spot,
        strike: Number(strike) || spot,
        days: Math.max(1, Number(days) || 1),
        vol: Math.max(0.01, (Number(iv) || 1) / 100),
        rate: (Number(rate) || 0) / 100,
        contracts: Math.max(1, Number(contracts) || 1),
        multiplier: Math.max(1, Number(multiplier) || 1),
        premium: Number(premium) || undefined,
      }),
    [kind, side, spot, strike, days, iv, rate, contracts, multiplier, premium],
  );
  const money = (v: number | null) => (v == null ? "Unlimited" : formatSignedMoney(Math.round(v * 100), currency));
  const num = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/[^\d.]/g, ""));

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[340px_minmax(0,1fr)] [&>*]:min-w-0">
      <section className="card card-pad space-y-3 text-xs text-muted">
        <p className="text-sm font-semibold text-ink">Option on {symbol}</p>
        <div className="grid grid-cols-2 gap-2">
          <Seg value={kind} options={["call", "put"]} onChange={(v) => setKind(v as OptionKind)} />
          <Seg value={side} options={["buy", "sell"]} onChange={(v) => setSide(v as "buy" | "sell")} />
        </div>
        <label className="block">Strike
          <div className="mt-1 flex gap-1.5">
            <select value={ladder.includes(Number(strike)) ? strike : ""} onChange={(e) => e.target.value && setStrike(e.target.value)} className="select h-10 flex-1 text-sm">
              <option value="">Custom</option>
              {ladder.map((k) => <option key={k} value={k}>{formatPrice(k, currency)}{Math.abs(k - spot) / spot < 0.0126 ? " (ATM)" : k < spot ? (kind === "call" ? " ITM" : " OTM") : kind === "call" ? " OTM" : " ITM"}</option>)}
            </select>
            <input inputMode="decimal" value={strike} onChange={num(setStrike)} className="input num h-10 w-28 text-sm" aria-label="Strike price" />
          </div>
        </label>
        <label className="block">Days to expiry
          <div className="mt-1 flex gap-1.5">
            <input inputMode="numeric" value={days} onChange={num(setDays)} className="input num h-10 w-20 text-sm" />
            {[7, 30, 60, 90].map((d) => <button key={d} type="button" onClick={() => setDays(String(d))} className={`h-10 flex-1 rounded-lg border text-xs font-semibold ${Number(days) === d ? "border-brand/60 text-brand" : "border-line hover:text-ink"}`}>{d}d</button>)}
          </div>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label>Implied vol %<input inputMode="decimal" value={iv} onChange={num(setIv)} className="input num mt-1 h-10 text-sm" /></label>
          <label>Risk-free %<input inputMode="decimal" value={rate} onChange={num(setRate)} className="input num mt-1 h-10 text-sm" /></label>
          <label>Contracts<input inputMode="numeric" value={contracts} onChange={num(setContracts)} className="input num mt-1 h-10 text-sm" /></label>
          <label>Lot size<input inputMode="numeric" value={multiplier} onChange={num(setMultiplier)} className="input num mt-1 h-10 text-sm" /></label>
        </div>
        <label className="block">Premium per unit (blank = model price {formatPrice(r.theoretical, currency)})
          <input inputMode="decimal" value={premium} placeholder={r.theoretical.toFixed(2)} onChange={num(setPremium)} className="input num mt-1 h-10 text-sm" />
        </label>
        <p className="text-[11px] text-faint">Implied vol defaults to the stock&apos;s historical volatility ({(histVol * 100).toFixed(1)}%). Use the exchange&apos;s quoted IV and premium for real contracts. Lot sizes differ by exchange (US 100; NSE sets one per stock).</p>
      </section>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label={side === "buy" ? "Cost" : "Credit received"} value={formatSignedMoney(Math.round(-r.cost * 100), currency)} sub={`${formatPrice(r.premium, currency)} per unit`} />
          <Tile label="Breakeven at expiry" value={formatPrice(r.breakeven, currency)} sub={pct((r.breakeven / spot - 1) * 100)} />
          <Tile label="Chance of profit" value={prob(r.probProfit)} sub={`In the money: ${prob(r.probItm)}`} />
          <Tile label="Max profit / loss" value={<span className="text-base">{money(r.maxProfit)}</span>} sub={`Loss: ${r.maxLoss == null ? "Unlimited" : formatSignedMoney(Math.round(-r.maxLoss * 100), currency)}`} />
        </div>
        <section className="card card-pad">
          <h2 className="text-sm font-semibold">Profit and loss at expiry</h2>
          <Payoff points={r.payoff} spot={spot} breakeven={r.breakeven} strike={Number(strike) || spot} currency={currency} />
        </section>
        <section className="card card-pad">
          <h2 className="text-sm font-semibold">Greeks (whole position)</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[
              ["Delta", (r.delta * Number(contracts || 1) * Number(multiplier || 1)).toFixed(2), "≈ units of stock exposure"],
              ["Gamma", (r.gamma * Number(contracts || 1) * Number(multiplier || 1)).toFixed(4), "delta change per 1 move"],
              ["Theta / day", formatSignedMoney(Math.round(r.theta * Number(contracts || 1) * Number(multiplier || 1) * 100), currency), "time decay"],
              ["Vega / 1% IV", formatSignedMoney(Math.round(r.vega * Number(contracts || 1) * Number(multiplier || 1) * 100), currency), "volatility sensitivity"],
            ].map(([k, v, s]) => (
              <div key={k}><p className="label">{k}</p><p className="num mt-1 font-semibold">{v}</p><p className="text-xs text-faint">{s}</p></div>
            ))}
          </div>
          <p className="mt-3 text-[11px] text-faint">Black-Scholes model for European-style options, no dividends. Probabilities are risk-neutral. Simulation only.</p>
        </section>
      </div>
    </div>
  );
}

function Seg({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <div className="flex rounded-lg bg-surface-2/70 p-0.5">
      {options.map((o) => (
        <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)} className={`h-9 flex-1 rounded-md text-sm font-semibold capitalize ${value === o ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>{o}</button>
      ))}
    </div>
  );
}

function Payoff({ points, spot, breakeven, strike, currency }: { points: { price: number; pnl: number }[]; spot: number; breakeven: number; strike: number; currency: string }) {
  const id = useId().replace(/:/g, "");
  const W = 640;
  const H = 220;
  const pad = 8;
  const xs = points.map((p) => p.price);
  const ys = points.map((p) => p.pnl);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const yMax = Math.max(1, ...ys);
  const yMin = Math.min(-1, ...ys);
  const X = (v: number) => pad + ((v - x0) / (x1 - x0)) * (W - 2 * pad);
  const Y = (v: number) => pad + ((yMax - v) / (yMax - yMin)) * (H - 2 * pad);
  const line = points.map((p, i) => `${i ? "L" : "M"}${X(p.price).toFixed(1)},${Y(p.pnl).toFixed(1)}`).join("");
  const area = `${line}L${X(x1).toFixed(1)},${Y(0).toFixed(1)}L${X(x0).toFixed(1)},${Y(0).toFixed(1)}Z`;
  const marks = [
    [spot, "Spot", "#f8fafc"],
    [strike, "Strike", "#94a3b8"],
    [breakeven, "Breakeven", "#5eead4"],
  ] as const;
  return (
    <div className="mt-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Payoff at expiry">
        <defs>
          <clipPath id={`${id}up`}><rect x="0" y="0" width={W} height={Y(0)} /></clipPath>
          <clipPath id={`${id}dn`}><rect x="0" y={Y(0)} width={W} height={H} /></clipPath>
        </defs>
        <path d={area} fill="rgba(34,197,94,0.18)" clipPath={`url(#${id}up)`} />
        <path d={area} fill="rgba(244,63,94,0.18)" clipPath={`url(#${id}dn)`} />
        <line x1={0} x2={W} y1={Y(0)} y2={Y(0)} stroke="rgba(148,163,184,0.35)" strokeDasharray="4 4" />
        <path d={line} fill="none" stroke="#e2e8f0" strokeWidth="2" />
        {marks.map(([v, , c]) => v >= x0 && v <= x1 && <line key={String(v) + c} x1={X(v)} x2={X(v)} y1={pad} y2={H - pad} stroke={c} strokeOpacity="0.5" strokeDasharray="2 3" />)}
      </svg>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {marks.map(([v, t, c]) => <span key={t} className="num"><span className="mr-1 inline-block size-2 rounded-full" style={{ background: c }} />{t} {formatPrice(v, currency)}</span>)}
        <span className="num">Range {formatPrice(x0, currency)} – {formatPrice(x1, currency)}</span>
      </div>
    </div>
  );
}
