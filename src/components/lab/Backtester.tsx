"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ColorType, LineSeries, createChart, type UTCTimestamp } from "lightweight-charts";
import { Play } from "lucide-react";
import { STRATEGIES, backtest, strategySignal, type BacktestResult, type StrategyId } from "@/lib/backtest";
import { validateFormula } from "@/lib/formula";
import type { Candle, Timeframe } from "@/lib/market/types";
import { formatPct, formatPrice } from "@/lib/money";

const PPY: Partial<Record<Timeframe, number>> = { "1D": 252, "1W": 52, "1h": 252 * 7 };

export function Backtester({ scripts }: { scripts: { id: string; name: string; formula: string }[] }) {
  const [symbol, setSymbol] = useState("AAPL");
  const [tf, setTf] = useState<Timeframe>("1D");
  const [strategy, setStrategy] = useState<StrategyId>("sma_cross");
  const def = STRATEGIES.find((s) => s.id === strategy)!;
  const [params, setParams] = useState<Record<string, number>>(Object.fromEntries(def.params.map((p) => [p.key, p.default])));
  const [script, setScript] = useState(scripts[0]?.formula ?? "ema(close, 10) - ema(close, 30)");
  const [capital, setCapital] = useState(10_000);
  const [fee, setFee] = useState(5);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ran, setRan] = useState<{ symbol: string; currency?: string } | null>(null);
  const chartRef = useRef<HTMLDivElement>(null);

  const scriptError = useMemo(() => (strategy === "script" ? validateFormula(script) : null), [strategy, script]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const s = symbol.trim().toUpperCase();
      const res = await fetch(`/api/candles?s=${encodeURIComponent(s)}&tf=${tf}`);
      if (!res.ok) throw new Error("Could not load price history for that symbol.");
      const { candles } = (await res.json()) as { candles: Candle[] };
      if (candles.length < 60) throw new Error("Not enough history to backtest.");
      const sig = strategySignal(strategy, candles, params, script);
      setResult(backtest(candles, sig, { capital, feeBps: fee, periodsPerYear: PPY[tf] ?? 252 }));
      setRan({ symbol: s });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backtest failed.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!chartRef.current || !result) return;
    const chart = createChart(chartRef.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#94a3b8", fontFamily: "var(--font-sans)", fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(148,163,184,0.06)" } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false },
    });
    const strat = chart.addSeries(LineSeries, { color: "#22c55e", lineWidth: 2, title: "Strategy", priceLineVisible: false });
    const hold = chart.addSeries(LineSeries, { color: "#94a3b8", lineWidth: 1, lineStyle: 2, title: "Buy & hold", priceLineVisible: false });
    strat.setData(result.equity.map((e) => ({ time: e.time as UTCTimestamp, value: e.value })));
    hold.setData(result.benchmark.map((e) => ({ time: e.time as UTCTimestamp, value: e.value })));
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [result]);

  const m = result?.metrics;
  return (
    <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
      <form
        className="card card-pad h-fit space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!scriptError) void run();
        }}
      >
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="text-xs text-muted">Symbol<input value={symbol} onChange={(e) => setSymbol(e.target.value)} maxLength={20} className="input mt-1 h-10" autoCapitalize="characters" /></label>
          <label className="text-xs text-muted">Bars
            <select value={tf} onChange={(e) => setTf(e.target.value as Timeframe)} className="select mt-1 h-10">
              <option value="1D">Daily (5y)</option><option value="1W">Weekly (10y)</option><option value="1h">Hourly (6m)</option>
            </select>
          </label>
        </div>
        <label className="block text-xs text-muted">Strategy
          <select value={strategy} onChange={(e) => { const id = e.target.value as StrategyId; setStrategy(id); setParams(Object.fromEntries(STRATEGIES.find((s) => s.id === id)!.params.map((p) => [p.key, p.default]))); }} className="select mt-1 h-10">
            {STRATEGIES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <p className="text-xs leading-relaxed text-faint">{def.description}</p>
        {def.params.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {def.params.map((p) => (
              <label key={p.key} className="text-xs text-muted">{p.label}
                <input type="number" min={p.min} max={p.max} step={p.step ?? 1} value={params[p.key] ?? p.default} onChange={(e) => setParams({ ...params, [p.key]: Math.min(p.max, Math.max(p.min, Number(e.target.value) || p.default)) })} className="input num mt-1 h-10" />
              </label>
            ))}
          </div>
        )}
        {strategy === "script" && (
          <div className="space-y-1.5">
            {scripts.length > 0 && (
              <select onChange={(e) => setScript(e.target.value)} defaultValue={scripts[0].formula} className="select h-9 text-sm" aria-label="Load a saved script">
                {scripts.map((s) => <option key={s.id} value={s.formula}>{s.name}</option>)}
              </select>
            )}
            <textarea value={script} onChange={(e) => setScript(e.target.value)} rows={5} spellCheck={false} className="w-full rounded-xl border border-line-strong bg-surface-2 p-3 font-mono text-[13px] outline-none focus:border-brand/60" aria-label="Script" />
            <p className={`text-xs ${scriptError ? "text-loss" : "text-gain"}`}>{scriptError ?? "Long while the first plot is above zero."}</p>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-muted">Starting capital<input type="number" min={100} max={1e9} value={capital} onChange={(e) => setCapital(Math.max(100, Number(e.target.value) || 10_000))} className="input num mt-1 h-10" /></label>
          <label className="text-xs text-muted">Fee (bps / side)<input type="number" min={0} max={200} value={fee} onChange={(e) => setFee(Math.min(200, Math.max(0, Number(e.target.value) || 0)))} className="input num mt-1 h-10" /></label>
        </div>
        <button disabled={busy || !!scriptError} className="btn-primary w-full"><Play className="size-4" aria-hidden /> {busy ? "Running…" : "Run backtest"}</button>
        {error && <p role="alert" className="text-sm text-loss">{error}</p>}
        <p className="text-xs text-faint">Long-only. Signals execute at the next bar&apos;s open, so there&apos;s no look-ahead. Past performance says little about the future.</p>
      </form>

      <div className="min-w-0 space-y-4">
        {!result ? (
          <div className="card card-pad grid min-h-80 place-items-center text-center text-sm text-muted">Pick a symbol and a strategy, then run it against years of real price history.</div>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Strategy return", formatPct(m!.totalReturnPct), m!.totalReturnPct],
                ["Buy & hold", formatPct(m!.buyHoldReturnPct), m!.buyHoldReturnPct],
                ["CAGR", formatPct(m!.cagrPct), m!.cagrPct],
                ["Sharpe", m!.sharpe == null ? "–" : m!.sharpe.toFixed(2), 0],
                ["Max drawdown", `${m!.maxDrawdownPct.toFixed(1)}%`, m!.maxDrawdownPct],
                ["B&H drawdown", `${m!.buyHoldMaxDrawdownPct.toFixed(1)}%`, m!.buyHoldMaxDrawdownPct],
                ["Trades / win rate", `${m!.trades} · ${m!.winRatePct == null ? "–" : `${m!.winRatePct.toFixed(0)}%`}`, 0],
                ["Time in market", `${m!.exposurePct.toFixed(0)}%`, 0],
              ].map(([k, v, t]) => (
                <div key={k as string} className="card card-pad">
                  <dt className="label">{k}</dt>
                  <dd className={`num mt-1 text-lg font-semibold ${(t as number) > 0 ? "text-gain" : (t as number) < 0 ? "text-loss" : ""}`}>{v}</dd>
                </div>
              ))}
            </dl>
            <section className="card card-pad">
              <div className="mb-2 flex items-center justify-between text-sm">
                <h2 className="font-semibold">{ran?.symbol} · equity curve</h2>
                <span className="flex items-center gap-3 text-xs text-muted"><span className="flex items-center gap-1"><span className="h-0.5 w-4 bg-gain" />Strategy</span><span className="flex items-center gap-1"><span className="h-0.5 w-4 bg-muted" />Buy &amp; hold</span></span>
              </div>
              <div ref={chartRef} className="h-80" role="img" aria-label="Strategy equity versus buy and hold" />
            </section>
            <section className="card overflow-x-auto">
              <table className="w-full min-w-[560px]">
                <thead className="border-b border-line"><tr><th className="th">Entry</th><th className="th text-right">Price</th><th className="th">Exit</th><th className="th text-right">Price</th><th className="th text-right">Return</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {result.trades.slice(-100).reverse().map((t) => (
                    <tr key={t.entryTime}>
                      <td className="td text-muted">{new Date(t.entryTime * 1000).toLocaleDateString("en-US")}</td>
                      <td className="td num text-right">{formatPrice(t.entryPrice)}</td>
                      <td className="td text-muted">{t.open ? "open" : new Date(t.exitTime * 1000).toLocaleDateString("en-US")}</td>
                      <td className="td num text-right">{formatPrice(t.exitPrice)}</td>
                      <td className={`td num text-right ${t.returnPct >= 0 ? "text-gain" : "text-loss"}`}>{formatPct(t.returnPct)}</td>
                    </tr>
                  ))}
                  {result.trades.length === 0 && <tr><td colSpan={5} className="td text-center text-muted">The strategy never entered a trade.</td></tr>}
                </tbody>
              </table>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
