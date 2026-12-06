"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { CandlestickSeries, ColorType, LineSeries, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { FastForward, Flag, RotateCcw, Search, SkipForward, StepForward } from "lucide-react";
import { alignCloses, replayScenario, type Scenario, type ScenarioTrade } from "@/lib/scenarios";
import { inferCurrency } from "@/lib/market/catalog";
import type { Candle } from "@/lib/market/types";
import type { ScenarioData } from "@/lib/scenarioData";
import { submitScenarioAction, type SubmitResult } from "@/actions/scenario";
import { formatPct, formatPrice, formatQty } from "@/lib/money";

type Extra = { symbol: string; name: string; fractional?: boolean };
type Saved = { day: number; trades: ScenarioTrade[]; finished?: boolean; extras?: Extra[] };
const MAX_EXTRAS = 12;

export function TimeTravelGame({ scenario }: { scenario: Scenario }) {
  const key = `ts.tt.${scenario.id}`;
  const [data, setData] = useState<ScenarioData | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [state, setState] = useState<Saved>({ day: 0, trades: [] });
  const [selected, setSelected] = useState(scenario.symbols[0].symbol);
  const [qty, setQty] = useState("10");
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [pending, startTransition] = useTransition();
  const [extraCandles, setExtraCandles] = useState<Record<string, Candle[]>>({});
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ symbol: string; name: string; exchange: string; type: string }[]>([]);
  const [searchMsg, setSearchMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const chartHost = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const resultChart = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) setState(JSON.parse(raw) as Saved);
    } catch {
      /* start fresh */
    }
    fetch(`/api/scenario?id=${scenario.id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: ScenarioData) => setData(d))
      .catch(() => setLoadError(true));
  }, [key, scenario.id]);

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  }, [key, state]);

  const extras = useMemo(() => state.extras ?? [], [state.extras]);
  const eff = useMemo(() => ({ ...scenario, symbols: [...scenario.symbols, ...extras] }), [scenario, extras]);
  const closes = useMemo(() => (data ? { ...data.closes, ...alignCloses(data.days, extraCandles) } : {}), [data, extraCandles]);
  const candlesBy = useMemo(() => (data ? { ...data.candles, ...extraCandles } : {}), [data, extraCandles]);

  // Companies searched for earlier are loaded again after a refresh.
  useEffect(() => {
    if (!data) return;
    for (const x of extras) {
      if (extraCandles[x.symbol]) continue;
      fetch(`/api/scenario/history?id=${scenario.id}&s=${encodeURIComponent(x.symbol)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((d: { candles: Candle[] }) => setExtraCandles((p) => ({ ...p, [x.symbol]: d.candles })))
        .catch(() => {});
    }
  }, [data, extras, extraCandles, scenario.id]);

  // Debounced company search (the same free search used across the site).
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setFound([]);
      return;
    }
    const ctrl = new AbortController();
    const id = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : []))
        .then((d: { symbol: string; name: string; exchange: string; type: string }[]) => setFound(d.filter((x) => x.type !== "INDEX").slice(0, 8)))
        .catch(() => {});
    }, 220);
    return () => {
      clearTimeout(id);
      ctrl.abort();
    };
  }, [q]);

  const addSymbol = async (r: { symbol: string; name: string; type: string }) => {
    setSearchMsg(null);
    if (!data) return;
    if (eff.symbols.some((x) => x.symbol === r.symbol)) {
      setSelected(r.symbol);
      setQ("");
      return;
    }
    if (extras.length >= MAX_EXTRAS) return setSearchMsg(`You can add up to ${MAX_EXTRAS} extra companies. Restart to clear them.`);
    if (inferCurrency(r.symbol) !== scenario.currency) return setSearchMsg(`${r.symbol} trades in ${inferCurrency(r.symbol)}, but this scenario is in ${scenario.currency}. Pick a ${scenario.currency} listing.`);
    setAdding(true);
    try {
      const res = await fetch(`/api/scenario/history?id=${scenario.id}&s=${encodeURIComponent(r.symbol)}`);
      if (!res.ok) return setSearchMsg(`No price history found for ${r.symbol} in this period.`);
      const { candles } = (await res.json()) as { candles: Candle[] };
      const days = data.days;
      if (candles[0].time > days[0] + 10 * 86_400 || candles[candles.length - 1].time < days[days.length - 1] - 10 * 86_400) {
        const first = new Date(candles[0].time * 1000).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
        return setSearchMsg(`${r.symbol} wasn't trading for the whole period (its first price here is ${first}), so it can't be used.`);
      }
      setExtraCandles((p) => ({ ...p, [r.symbol]: candles }));
      setState((st) => ({ ...st, extras: [...(st.extras ?? []), { symbol: r.symbol, name: r.name, fractional: r.type === "CRYPTO" }] }));
      setSelected(r.symbol);
      setQ("");
      setFound([]);
    } catch {
      setSearchMsg("Couldn't load that company. Try again.");
    } finally {
      setAdding(false);
    }
  };

  const n = data?.days.length ?? 0;
  const day = Math.min(state.day, Math.max(0, n - 1));
  const sim = useMemo(() => (data ? replayScenario(eff, closes, day + 1, state.trades) : null), [data, eff, closes, day, state.trades]);
  const value = sim?.values[sim.values.length - 1] ?? scenario.startingCash;
  const bench = data?.closes[scenario.benchmark.symbol] ?? [];
  const benchPct = bench.length ? (bench[day] / bench[0] - 1) * 100 : 0;
  const price = closes[selected]?.[day] ?? 0;
  const fractional = eff.symbols.find((s) => s.symbol === selected)?.fractional ?? false;
  const fmt = (v: number) => formatPrice(v, scenario.currency, 0);

  // Chart of the selected symbol, revealed up to the current day only.
  useEffect(() => {
    if (!chartHost.current || !data) return;
    const chart = createChart(chartHost.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#94a3b8", fontFamily: "var(--font-sans)", fontSize: 11 },
      grid: { vertLines: { color: "rgba(148,163,184,0.06)" }, horzLines: { color: "rgba(148,163,184,0.06)" } },
      rightPriceScale: { borderColor: "rgba(148,163,184,0.15)" },
      timeScale: { borderColor: "rgba(148,163,184,0.15)" },
    });
    seriesRef.current = chart.addSeries(CandlestickSeries, { upColor: "#26a69a", downColor: "#ef5350", borderVisible: false, wickUpColor: "#26a69a", wickDownColor: "#ef5350" });
    chartRef.current = chart;
    return () => {
      chart.remove();
      chartRef.current = null;
    };
  }, [data]);

  useEffect(() => {
    if (!data || !seriesRef.current) return;
    const cutoff = data.days[day];
    const bars = (candlesBy[selected] ?? []).filter((c) => c.time <= cutoff);
    seriesRef.current.setData(bars.map((c) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close })));
    chartRef.current?.timeScale().fitContent();
  }, [data, day, selected, candlesBy]);

  useEffect(() => {
    if (!result?.report || !resultChart.current || !data) return;
    const full = replayScenario(eff, closes, n, state.trades);
    const chart = createChart(resultChart.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#94a3b8", fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(148,163,184,0.06)" } },
      rightPriceScale: { borderVisible: false, mode: 2 },
      timeScale: { borderVisible: false },
    });
    chart.addSeries(LineSeries, { color: "#22c55e", lineWidth: 2, title: "You", priceLineVisible: false }).setData(full.values.map((v, i) => ({ time: data.days[i] as UTCTimestamp, value: v })));
    chart.addSeries(LineSeries, { color: "#94a3b8", lineWidth: 1, title: scenario.benchmark.name, priceLineVisible: false }).setData(bench.map((v, i) => ({ time: data.days[i] as UTCTimestamp, value: v })));
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [result, data, n, scenario, eff, closes, state.trades, bench]);

  const trade = (side: "buy" | "sell") => {
    setMsg(null);
    const q = Number(qty);
    if (!(q > 0) || (!fractional && !Number.isInteger(q))) return setMsg({ error: fractional ? "Enter a quantity above zero." : "Shares trade in whole units." });
    if (!sim) return;
    if (side === "buy" && q * price > sim.cash + 1e-6) return setMsg({ error: `Not enough cash: you have ${fmt(sim.cash)}.` });
    if (side === "sell" && (sim.holdings[selected] ?? 0) + 1e-9 < q) return setMsg({ error: `You hold ${formatQty(sim.holdings[selected] ?? 0)} ${selected}.` });
    setState((s) => ({ ...s, trades: [...s.trades, { day, symbol: selected, side, quantity: q }] }));
    setMsg({ ok: `${side === "buy" ? "Bought" : "Sold"} ${formatQty(q)} ${selected} at ${formatPrice(price, scenario.currency)}.` });
  };

  const advance = (k: number) => setState((s) => ({ ...s, day: Math.min(n - 1, s.day + k) }));
  const finish = () => {
    setState((s) => ({ ...s, day: n - 1, finished: true }));
    startTransition(async () => setResult(await submitScenarioAction(scenario.id, state.trades, extras.map((x) => x.symbol))));
  };
  const restart = () => {
    setState({ day: 0, trades: [] });
    setExtraCandles({});
    setResult(null);
    setMsg(null);
  };

  if (loadError) return <p className="card card-pad text-sm text-loss">Couldn&apos;t load historical data for this scenario. Please try again later.</p>;
  if (!data || !sim) return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]"><div className="skeleton h-[480px]" /><div className="skeleton h-[480px]" /></div>;

  const date = new Date(data.days[day] * 1000).toLocaleDateString("en-US", { weekday: "short", year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  const ret = (value / scenario.startingCash - 1) * 100;

  return (
    <div className="space-y-4">
      <div className="card card-pad grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-2">
          <p className="label">Trading day {day + 1} of {n}</p>
          <p className="mt-1 text-xl font-semibold">{date}</p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full bg-brand" style={{ width: `${((day + 1) / n) * 100}%` }} /></div>
        </div>
        <div><p className="label">Your account</p><p className="num mt-1 text-xl font-semibold">{fmt(value)}</p><p className={`num text-sm ${ret >= 0 ? "text-gain" : "text-loss"}`}>{formatPct(ret)}</p></div>
        <div><p className="label">{scenario.benchmark.name}</p><p className={`num mt-1 text-xl font-semibold ${benchPct >= 0 ? "text-gain" : "text-loss"}`}>{formatPct(benchPct)}</p><p className="text-sm text-muted">since start</p></div>
        <div className="flex items-start justify-between gap-2">
          <div><p className="label">Cash</p><p className="num mt-1 text-xl font-semibold">{fmt(sim.cash)}</p><p className="text-sm text-muted">{sim.trades} trades</p></div>
          {(state.day > 0 || state.trades.length > 0) && (
            <button type="button" onClick={restart} className="btn-ghost btn-sm shrink-0" title="Go back to day one with your starting cash"><RotateCcw className="size-3.5" aria-hidden /> Restart</button>
          )}
        </div>
      </div>

      {data.source === "simulated" && <p className="rounded-lg border border-amber-300/30 bg-amber-300/5 px-3 py-2 text-sm text-amber-300">Historical data is unavailable right now, so this run uses simulated prices and won&apos;t reflect the real event.</p>}

      {result?.report ? (
        <section className="card card-pad space-y-4" aria-live="polite">
          <h2 className="text-xl font-semibold">Scenario complete</h2>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[["Your return", formatPct(result.report.returnPct), result.report.returnPct], [scenario.benchmark.name, formatPct(result.report.benchmarkPct), result.report.benchmarkPct], ["Max drawdown", `${result.report.maxDrawdownPct.toFixed(1)}%`, result.report.maxDrawdownPct], ["Trades", String(result.report.trades), 0]].map(([k, v, t]) => (
              <div key={k as string} className="rounded-xl bg-surface-2/60 p-3"><dt className="label">{k}</dt><dd className={`num mt-1 text-lg font-semibold ${(t as number) > 0 ? "text-gain" : (t as number) < 0 ? "text-loss" : ""}`}>{v}</dd></div>
            ))}
          </dl>
          <div ref={resultChart} className="h-64" role="img" aria-label="Your account versus the benchmark, as percentage change" />
          {result.summary && <p className="rounded-xl border border-brand/25 bg-brand/5 p-4 text-sm leading-relaxed">{result.summary}</p>}
          <ul className="space-y-1.5 text-sm text-muted">{result.report.notes.map((x) => <li key={x}>· {x}</li>)}</ul>
          <button type="button" onClick={restart} className="btn-ghost"><RotateCcw className="size-4" aria-hidden /> Play again</button>
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section className="card flex flex-col p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2 px-1">
              <h2 className="font-semibold">{selected}</h2>
              <span className="num text-sm text-muted">{formatPrice(price, scenario.currency)}</span>
              <div className="ml-auto flex flex-wrap gap-1.5">
                <button type="button" onClick={() => advance(1)} disabled={day >= n - 1} className="btn-ghost btn-sm"><StepForward className="size-4" aria-hidden /> Next day</button>
                <button type="button" onClick={() => advance(5)} disabled={day >= n - 1} className="btn-ghost btn-sm"><SkipForward className="size-4" aria-hidden /> +1 week</button>
                <button type="button" onClick={() => advance(21)} disabled={day >= n - 1} className="btn-ghost btn-sm"><FastForward className="size-4" aria-hidden /> +1 month</button>
                <button type="button" onClick={finish} disabled={pending} className="btn-primary btn-sm"><Flag className="size-4" aria-hidden /> {pending ? "Scoring…" : day >= n - 1 ? "See results" : "Finish now"}</button>
              </div>
            </div>
            <div ref={chartHost} className="min-h-[420px] flex-1" role="img" aria-label={`${selected} price up to ${date}`} />
          </section>
          <aside className="space-y-4">
            <div className="card card-pad space-y-3">
              <div className="relative">
                <label className="block text-xs text-muted">Search any company
                  <span className="relative mt-1 block">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
                    <input value={q} onChange={(e) => { setQ(e.target.value); setSearchMsg(null); }} placeholder="e.g. Tesla, NVDA, Reliance" className="input h-10 pl-9 text-sm" autoComplete="off" />
                  </span>
                </label>
                {(found.length > 0 || adding) && q.trim().length >= 2 && (
                  <ul className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-line-strong bg-surface p-1 shadow-2xl shadow-black/70">
                    {adding && <li className="px-3 py-2 text-sm text-muted">Loading history…</li>}
                    {found.map((r) => (
                      <li key={r.symbol}>
                        <button type="button" onClick={() => void addSymbol(r)} className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-surface-2">
                          <span className="w-20 shrink-0 truncate text-sm font-semibold">{r.symbol}</span>
                          <span className="min-w-0 flex-1"><span className="block truncate text-sm">{r.name}</span><span className="block truncate text-[11px] text-faint">{r.exchange}</span></span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {searchMsg && <p role="alert" className="mt-2 text-xs text-loss">{searchMsg}</p>}
              </div>
              <label className="block text-xs text-muted">Instrument
                <select value={selected} onChange={(e) => setSelected(e.target.value)} className="select mt-1 h-10">
                  {eff.symbols.map((s) => <option key={s.symbol} value={s.symbol}>{s.symbol} · {s.name}</option>)}
                </select>
              </label>
              <label className="block text-xs text-muted">Quantity<input value={qty} onChange={(e) => setQty(e.target.value.replace(fractional ? /[^\d.]/g : /\D/g, ""))} inputMode="decimal" className="input num mt-1 h-10" /></label>
              <p className="text-xs text-muted">≈ {fmt(Number(qty) * price || 0)} at today&apos;s close</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => trade("buy")} className="btn-buy">Buy</button>
                <button type="button" onClick={() => trade("sell")} className="btn-sell">Sell</button>
              </div>
              {msg?.error && <p role="alert" className="text-sm text-loss">{msg.error}</p>}
              {msg?.ok && <p role="status" className="text-sm text-gain">{msg.ok}</p>}
            </div>
            <div className="card card-pad">
              <p className="label mb-2">Holdings</p>
              <ul className="divide-y divide-line text-sm">
                {eff.symbols.map((s) => {
                  const c = closes[s.symbol] ?? [];
                  const chg = c[0] ? (c[day] / c[0] - 1) * 100 : 0;
                  const held = sim.holdings[s.symbol] ?? 0;
                  return (
                    <li key={s.symbol}>
                      <button type="button" onClick={() => setSelected(s.symbol)} className={`flex w-full cursor-pointer items-center justify-between gap-2 py-2 text-left ${selected === s.symbol ? "text-brand" : ""}`}>
                        <span><span className="font-medium">{s.symbol}</span>{held > 0 && <span className="ml-2 text-xs text-muted">× {formatQty(held)}</span>}</span>
                        <span className="num text-xs"><span className="text-muted">{formatPrice(c[day] ?? 0)}</span> <span className={chg >= 0 ? "text-gain" : "text-loss"}>{formatPct(chg, 1)}</span></span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-xs text-faint">% change since the scenario began. Trades fill at the day&apos;s close.</p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
