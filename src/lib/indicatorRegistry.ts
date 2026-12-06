import * as ta from "./indicators";
import type { Series } from "./indicators";

export type Bars = { time: number[]; open: Series; high: Series; low: Series; close: Series; volume: Series };

export type IndicatorParam = { key: string; label: string; default: number; min: number; max: number; step?: number };
export type IndicatorOutput = { key: string; label: string; color: string; kind?: "line" | "histogram" };
export type IndicatorDef = {
  id: string;
  name: string;
  short: string;
  group: "Moving averages" | "Bands & channels" | "Trend" | "Momentum" | "Volume" | "Volatility";
  placement: "overlay" | "pane";
  params: IndicatorParam[];
  outputs: IndicatorOutput[];
  /** Horizontal guide lines for oscillators, e.g. RSI 30/70. */
  levels?: number[];
  compute: (b: Bars, p: Record<string, number>) => Record<string, Series>;
};

const len = (def = 14, max = 500): IndicatorParam => ({ key: "length", label: "Length", default: def, min: 1, max });

export const INDICATORS: IndicatorDef[] = [
  { id: "sma", name: "Simple Moving Average", short: "SMA", group: "Moving averages", placement: "overlay", params: [len(20)], outputs: [{ key: "v", label: "SMA", color: "#f59e0b" }], compute: (b, p) => ({ v: ta.sma(b.close, p.length) }) },
  { id: "ema", name: "Exponential Moving Average", short: "EMA", group: "Moving averages", placement: "overlay", params: [len(21)], outputs: [{ key: "v", label: "EMA", color: "#38bdf8" }], compute: (b, p) => ({ v: ta.ema(b.close, p.length) }) },
  { id: "wma", name: "Weighted Moving Average", short: "WMA", group: "Moving averages", placement: "overlay", params: [len(20)], outputs: [{ key: "v", label: "WMA", color: "#a78bfa" }], compute: (b, p) => ({ v: ta.wma(b.close, p.length) }) },
  { id: "hma", name: "Hull Moving Average", short: "HMA", group: "Moving averages", placement: "overlay", params: [len(21)], outputs: [{ key: "v", label: "HMA", color: "#f472b6" }], compute: (b, p) => ({ v: ta.hma(b.close, p.length) }) },
  { id: "vwap", name: "VWAP (session)", short: "VWAP", group: "Volume", placement: "overlay", params: [], outputs: [{ key: "v", label: "VWAP", color: "#e879f9" }], compute: (b) => ({ v: ta.vwap(b.time, b.high, b.low, b.close, b.volume) }) },
  {
    id: "bb", name: "Bollinger Bands", short: "BB", group: "Bands & channels", placement: "overlay",
    params: [len(20), { key: "mult", label: "StdDev", default: 2, min: 0.5, max: 5, step: 0.5 }],
    outputs: [{ key: "upper", label: "Upper", color: "#60a5fa" }, { key: "mid", label: "Basis", color: "#f59e0b" }, { key: "lower", label: "Lower", color: "#60a5fa" }],
    compute: (b, p) => ta.bollinger(b.close, p.length, p.mult),
  },
  {
    id: "kc", name: "Keltner Channels", short: "KC", group: "Bands & channels", placement: "overlay",
    params: [len(20), { key: "mult", label: "ATR mult", default: 2, min: 0.5, max: 5, step: 0.5 }],
    outputs: [{ key: "upper", label: "Upper", color: "#2dd4bf" }, { key: "mid", label: "Basis", color: "#94a3b8" }, { key: "lower", label: "Lower", color: "#2dd4bf" }],
    compute: (b, p) => ta.keltner(b.high, b.low, b.close, p.length, p.mult),
  },
  {
    id: "dc", name: "Donchian Channels", short: "DC", group: "Bands & channels", placement: "overlay", params: [len(20)],
    outputs: [{ key: "upper", label: "Upper", color: "#34d399" }, { key: "mid", label: "Basis", color: "#94a3b8" }, { key: "lower", label: "Lower", color: "#fb7185" }],
    compute: (b, p) => ta.donchian(b.high, b.low, p.length),
  },
  {
    id: "st", name: "Supertrend", short: "Supertrend", group: "Trend", placement: "overlay",
    params: [len(10), { key: "mult", label: "Factor", default: 3, min: 0.5, max: 10, step: 0.5 }],
    outputs: [{ key: "line", label: "Supertrend", color: "#22c55e" }],
    compute: (b, p) => ({ line: ta.supertrend(b.high, b.low, b.close, p.length, p.mult).line }),
  },
  {
    id: "psar", name: "Parabolic SAR", short: "SAR", group: "Trend", placement: "overlay",
    params: [{ key: "step", label: "Step", default: 0.02, min: 0.005, max: 0.2, step: 0.005 }, { key: "max", label: "Max", default: 0.2, min: 0.05, max: 1, step: 0.05 }],
    outputs: [{ key: "v", label: "SAR", color: "#fbbf24" }],
    compute: (b, p) => ({ v: ta.psar(b.high, b.low, p.step, p.max) }),
  },
  {
    id: "ichimoku", name: "Ichimoku Cloud", short: "Ichimoku", group: "Trend", placement: "overlay",
    params: [{ key: "conv", label: "Conversion", default: 9, min: 1, max: 100 }, { key: "base", label: "Base", default: 26, min: 1, max: 200 }, { key: "spanB", label: "Span B", default: 52, min: 1, max: 300 }],
    outputs: [{ key: "tenkan", label: "Conversion", color: "#38bdf8" }, { key: "kijun", label: "Base", color: "#f87171" }, { key: "spanA", label: "Lead A", color: "#4ade80" }, { key: "spanB", label: "Lead B", color: "#f472b6" }],
    compute: (b, p) => ta.ichimoku(b.high, b.low, b.close, p.conv, p.base, p.spanB),
  },
  { id: "rsi", name: "Relative Strength Index", short: "RSI", group: "Momentum", placement: "pane", params: [len(14)], levels: [30, 70], outputs: [{ key: "v", label: "RSI", color: "#a78bfa" }], compute: (b, p) => ({ v: ta.rsi(b.close, p.length) }) },
  {
    id: "macd", name: "MACD", short: "MACD", group: "Momentum", placement: "pane",
    params: [{ key: "fast", label: "Fast", default: 12, min: 1, max: 200 }, { key: "slow", label: "Slow", default: 26, min: 1, max: 300 }, { key: "signal", label: "Signal", default: 9, min: 1, max: 100 }],
    levels: [0],
    outputs: [{ key: "hist", label: "Histogram", color: "#64748b", kind: "histogram" }, { key: "macd", label: "MACD", color: "#38bdf8" }, { key: "signal", label: "Signal", color: "#f59e0b" }],
    compute: (b, p) => ta.macd(b.close, p.fast, p.slow, p.signal),
  },
  {
    id: "stoch", name: "Stochastic", short: "Stoch", group: "Momentum", placement: "pane",
    params: [{ key: "k", label: "%K", default: 14, min: 1, max: 200 }, { key: "d", label: "%D", default: 3, min: 1, max: 50 }, { key: "smooth", label: "Smooth", default: 3, min: 1, max: 50 }],
    levels: [20, 80],
    outputs: [{ key: "k", label: "%K", color: "#38bdf8" }, { key: "d", label: "%D", color: "#f59e0b" }],
    compute: (b, p) => ta.stoch(b.high, b.low, b.close, p.k, p.d, p.smooth),
  },
  { id: "cci", name: "Commodity Channel Index", short: "CCI", group: "Momentum", placement: "pane", params: [len(20)], levels: [-100, 100], outputs: [{ key: "v", label: "CCI", color: "#2dd4bf" }], compute: (b, p) => ({ v: ta.cci(b.high, b.low, b.close, p.length) }) },
  { id: "willr", name: "Williams %R", short: "%R", group: "Momentum", placement: "pane", params: [len(14)], levels: [-80, -20], outputs: [{ key: "v", label: "%R", color: "#f472b6" }], compute: (b, p) => ({ v: ta.williamsR(b.high, b.low, b.close, p.length) }) },
  { id: "roc", name: "Rate of Change", short: "ROC", group: "Momentum", placement: "pane", params: [len(9)], levels: [0], outputs: [{ key: "v", label: "ROC", color: "#60a5fa" }], compute: (b, p) => ({ v: ta.roc(b.close, p.length) }) },
  { id: "mfi", name: "Money Flow Index", short: "MFI", group: "Volume", placement: "pane", params: [len(14)], levels: [20, 80], outputs: [{ key: "v", label: "MFI", color: "#fbbf24" }], compute: (b, p) => ({ v: ta.mfi(b.high, b.low, b.close, b.volume, p.length) }) },
  { id: "obv", name: "On-Balance Volume", short: "OBV", group: "Volume", placement: "pane", params: [], outputs: [{ key: "v", label: "OBV", color: "#34d399" }], compute: (b) => ({ v: ta.obv(b.close, b.volume) }) },
  { id: "atr", name: "Average True Range", short: "ATR", group: "Volatility", placement: "pane", params: [len(14)], outputs: [{ key: "v", label: "ATR", color: "#fb923c" }], compute: (b, p) => ({ v: ta.atr(b.high, b.low, b.close, p.length) }) },
  {
    id: "adx", name: "Average Directional Index", short: "ADX", group: "Trend", placement: "pane", params: [len(14)], levels: [25],
    outputs: [{ key: "adx", label: "ADX", color: "#f8fafc" }, { key: "plusDI", label: "+DI", color: "#22c55e" }, { key: "minusDI", label: "−DI", color: "#ef4444" }],
    compute: (b, p) => ta.adx(b.high, b.low, b.close, p.length),
  },
];

export const findIndicator = (id: string) => INDICATORS.find((i) => i.id === id);

export function defaultParams(def: IndicatorDef): Record<string, number> {
  return Object.fromEntries(def.params.map((p) => [p.key, p.default]));
}

/** Clamp user-entered params to each indicator's allowed range. */
export function sanitizeParams(def: IndicatorDef, params: Record<string, unknown>): Record<string, number> {
  return Object.fromEntries(
    def.params.map((p) => {
      const v = Number(params[p.key]);
      return [p.key, Number.isFinite(v) ? Math.min(p.max, Math.max(p.min, v)) : p.default];
    }),
  );
}

/** "EMA", then "EMA 1", "EMA 2"… for repeated copies of the same indicator. */
export function indicatorLabel(list: { uid: string; id: string }[], uid: string): string {
  const item = list.find((x) => x.uid === uid);
  const def = item && findIndicator(item.id);
  if (!item || !def) return "";
  const n = list.filter((x) => x.id === item.id).findIndex((x) => x.uid === uid);
  return n > 0 ? `${def.short} ${n}` : def.short;
}

const LADDER = [9, 21, 50, 100, 200, 14, 20, 30];

/** Defaults for a newly added copy: an unused period, so duplicates never overlap exactly. */
export function paramsForNewCopy(def: IndicatorDef, existing: Record<string, number>[]): Record<string, number> {
  const params = defaultParams(def);
  const key = def.params.find((p) => p.key === "length" || p.key === "fast")?.key;
  if (!key || existing.length === 0) return params;
  const used = new Set(existing.map((e) => e[key]));
  const next = [params[key], ...LADDER].find((v) => !used.has(v));
  if (next != null) params[key] = next;
  return params;
}
