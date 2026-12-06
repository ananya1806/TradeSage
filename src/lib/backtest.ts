import * as ta from "./indicators";
import { runFormula } from "./formula";
import type { Candle } from "./market/types";

export type StrategyId = "sma_cross" | "ema_cross" | "rsi" | "macd" | "bollinger" | "breakout" | "script";

export const STRATEGIES: { id: StrategyId; name: string; description: string; params: { key: string; label: string; default: number; min: number; max: number; step?: number }[] }[] = [
  { id: "sma_cross", name: "SMA crossover", description: "Long while the fast simple average is above the slow one.", params: [{ key: "fast", label: "Fast", default: 20, min: 2, max: 200 }, { key: "slow", label: "Slow", default: 50, min: 3, max: 400 }] },
  { id: "ema_cross", name: "EMA crossover", description: "Long while the fast exponential average is above the slow one.", params: [{ key: "fast", label: "Fast", default: 12, min: 2, max: 200 }, { key: "slow", label: "Slow", default: 26, min: 3, max: 400 }] },
  { id: "rsi", name: "RSI mean reversion", description: "Buy when RSI drops below the lower level, sell when it rises above the upper level.", params: [{ key: "length", label: "Length", default: 14, min: 2, max: 100 }, { key: "lower", label: "Buy below", default: 30, min: 1, max: 50 }, { key: "upper", label: "Sell above", default: 70, min: 50, max: 99 }] },
  { id: "macd", name: "MACD signal", description: "Long while the MACD line is above its signal line.", params: [{ key: "fast", label: "Fast", default: 12, min: 2, max: 100 }, { key: "slow", label: "Slow", default: 26, min: 3, max: 200 }, { key: "signal", label: "Signal", default: 9, min: 2, max: 50 }] },
  { id: "bollinger", name: "Bollinger reversion", description: "Buy a close below the lower band, exit at the middle band.", params: [{ key: "length", label: "Length", default: 20, min: 5, max: 200 }, { key: "mult", label: "StdDev", default: 2, min: 0.5, max: 4, step: 0.5 }] },
  { id: "breakout", name: "Donchian breakout", description: "Buy a close above the prior N-bar high, exit below the prior N-bar low.", params: [{ key: "entry", label: "Entry bars", default: 20, min: 2, max: 200 }, { key: "exit", label: "Exit bars", default: 10, min: 2, max: 200 }] },
  { id: "script", name: "My script", description: "Long while the first plot of your TradeSage Script is above zero.", params: [] },
];

/** 1 = hold a long position after this bar's close, 0 = flat. */
export function strategySignal(id: StrategyId, candles: Candle[], p: Record<string, number>, script?: string): number[] {
  const c = candles.map((x) => x.close);
  const h = candles.map((x) => x.high);
  const l = candles.map((x) => x.low);
  const above = (a: number[], b: number[]) => a.map((v, i) => (Number.isFinite(v) && Number.isFinite(b[i]) && v > b[i] ? 1 : 0));
  const stateful = (enter: (i: number) => boolean, exit: (i: number) => boolean) => {
    let pos = 0;
    return c.map((_, i) => {
      if (!pos && enter(i)) pos = 1;
      else if (pos && exit(i)) pos = 0;
      return pos;
    });
  };
  switch (id) {
    case "sma_cross": return above(ta.sma(c, p.fast), ta.sma(c, p.slow));
    case "ema_cross": return above(ta.ema(c, p.fast), ta.ema(c, p.slow));
    case "macd": { const m = ta.macd(c, p.fast, p.slow, p.signal); return above(m.macd, m.signal); }
    case "rsi": { const r = ta.rsi(c, p.length); return stateful((i) => r[i] < p.lower, (i) => r[i] > p.upper); }
    case "bollinger": { const b = ta.bollinger(c, p.length, p.mult); return stateful((i) => c[i] < b.lower[i], (i) => c[i] > b.mid[i]); }
    case "breakout": {
      const hi = ta.shift(ta.highest(h, p.entry), 1);
      const lo = ta.shift(ta.lowest(l, p.exit), 1);
      return stateful((i) => c[i] > hi[i], (i) => c[i] < lo[i]);
    }
    case "script": {
      const bars = { time: candles.map((x) => x.time), open: candles.map((x) => x.open), high: h, low: l, close: c, volume: candles.map((x) => x.volume) };
      const [first] = runFormula(script ?? "", bars);
      return first.values.map((v) => (Number.isFinite(v) && v > 0 ? 1 : 0));
    }
  }
}

export type BacktestTrade = { entryTime: number; entryPrice: number; exitTime: number; exitPrice: number; returnPct: number; open: boolean };
export type BacktestResult = {
  equity: { time: number; value: number }[];
  benchmark: { time: number; value: number }[];
  trades: BacktestTrade[];
  metrics: { totalReturnPct: number; cagrPct: number; maxDrawdownPct: number; sharpe: number | null; trades: number; winRatePct: number | null; exposurePct: number; buyHoldReturnPct: number; buyHoldMaxDrawdownPct: number };
};

function maxDrawdown(values: number[]): number {
  let peak = values[0] ?? 0;
  let dd = 0;
  for (const v of values) {
    peak = Math.max(peak, v);
    if (peak > 0) dd = Math.min(dd, v / peak - 1);
  }
  return dd * 100;
}

/**
 * Long-only, all-in/all-out simulation. A signal formed at bar i's close is executed at bar i+1's
 * open (no look-ahead). Fees are charged on each side in basis points.
 */
export function backtest(candles: Candle[], signal: number[], opts: { capital?: number; feeBps?: number; periodsPerYear?: number } = {}): BacktestResult {
  const capital = opts.capital ?? 10_000;
  const fee = (opts.feeBps ?? 5) / 10_000;
  const ppy = opts.periodsPerYear ?? 252;
  let cash = capital;
  let units = 0;
  let entry: { time: number; price: number } | null = null;
  let barsIn = 0;
  const trades: BacktestTrade[] = [];
  const equity: { time: number; value: number }[] = [];

  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i];
    const want = i > 0 ? signal[i - 1] : 0;
    if (want && !units && bar.open > 0) {
      units = (cash * (1 - fee)) / bar.open;
      cash = 0;
      entry = { time: bar.time, price: bar.open };
    } else if (!want && units) {
      cash = units * bar.open * (1 - fee);
      trades.push({ entryTime: entry!.time, entryPrice: entry!.price, exitTime: bar.time, exitPrice: bar.open, returnPct: (bar.open / entry!.price - 1) * 100, open: false });
      units = 0;
      entry = null;
    }
    if (units) barsIn++;
    equity.push({ time: bar.time, value: cash + units * bar.close });
  }
  const last = candles[candles.length - 1];
  if (units && entry && last) trades.push({ entryTime: entry.time, entryPrice: entry.price, exitTime: last.time, exitPrice: last.close, returnPct: (last.close / entry.price - 1) * 100, open: true });

  const first = candles[0];
  const benchmark = candles.map((b) => ({ time: b.time, value: first ? (capital * b.close) / first.close : capital }));
  const finalValue = equity[equity.length - 1]?.value ?? capital;
  const years = candles.length / ppy;
  const rets = equity.slice(1).map((e, i) => e.value / equity[i].value - 1);
  const m = rets.reduce((a, b) => a + b, 0) / Math.max(1, rets.length);
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, rets.length - 1));
  const closed = trades.filter((t) => !t.open);

  return {
    equity,
    benchmark,
    trades,
    metrics: {
      totalReturnPct: (finalValue / capital - 1) * 100,
      cagrPct: years > 0 ? ((finalValue / capital) ** (1 / years) - 1) * 100 : 0,
      maxDrawdownPct: maxDrawdown(equity.map((e) => e.value)),
      sharpe: sd > 1e-12 ? (m / sd) * Math.sqrt(ppy) : null,
      trades: trades.length,
      winRatePct: closed.length ? (closed.filter((t) => t.returnPct > 0).length / closed.length) * 100 : null,
      exposurePct: candles.length ? (barsIn / candles.length) * 100 : 0,
      buyHoldReturnPct: first && last ? (last.close / first.close - 1) * 100 : 0,
      buyHoldMaxDrawdownPct: maxDrawdown(benchmark.map((b) => b.value)),
    },
  };
}
