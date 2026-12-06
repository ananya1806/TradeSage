import * as ta from "./indicators";
import type { Candle } from "./market/types";
import { technicalSummary } from "./technicals";

/**
 * Horizon analysis and options pricing. Everything here is a transparent statistical model
 * (lognormal prices, EWMA volatility, shrunk drift, Black-Scholes), not a forecast service:
 * the ranges say how far prices usually move, not where they will go.
 */

export type HorizonId = "intraday" | "short" | "long" | "custom";

export const HORIZONS: Record<Exclude<HorizonId, "custom">, { label: string; days: number; note: string }> = {
  intraday: { label: "Intraday", days: 1, note: "Rest of one session, from 15-minute bars" },
  short: { label: "Short term", days: 14, note: "About two weeks (swing trade)" },
  long: { label: "Long term", days: 365, note: "One year (investment)" },
};

/** Standard normal CDF (Abramowitz & Stegun 7.1.26, error < 1.5e-7). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

const normPdf = (x: number) => Math.exp(-(x * x) / 2) / Math.sqrt(2 * Math.PI);

function logReturns(closes: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < closes.length; i++) if (closes[i] > 0 && closes[i - 1] > 0) out.push(Math.log(closes[i] / closes[i - 1]));
  return out;
}

/** Per-bar volatility: half RiskMetrics EWMA (lambda 0.94, reacts fast), half 1-year sample (stable). */
export function barVolatility(closes: number[]): number {
  const r = logReturns(closes);
  if (r.length < 10) return 0.02;
  let ewma = r.slice(0, 20).reduce((s, x) => s + x * x, 0) / Math.min(20, r.length);
  for (const x of r) ewma = 0.94 * ewma + 0.06 * x * x;
  const recent = r.slice(-252);
  const mean = recent.reduce((s, x) => s + x, 0) / recent.length;
  const sample = recent.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, recent.length - 1);
  return Math.sqrt(0.5 * ewma + 0.5 * sample);
}

/** Trading days in a calendar span; crypto trades every day. */
export const tradingDaysIn = (calendarDays: number, crypto: boolean) => Math.max(1 / 6.5, crypto ? calendarDays : (calendarDays * 252) / 365);

export type Level = { price: number; touches: number };

/** Swing highs and lows (5-bar pivots) clustered within half an ATR, nearest first. */
export function supportResistance(candles: Candle[], price: number): { supports: Level[]; resistances: Level[] } {
  const bars = candles.slice(-250);
  if (bars.length < 15) return { supports: [], resistances: [] };
  const h = bars.map((b) => b.high);
  const l = bars.map((b) => b.low);
  const c = bars.map((b) => b.close);
  const atrNow = ta.atr(h, l, c, 14).filter(Number.isFinite).pop() ?? price * 0.01;
  const pivots: number[] = [];
  for (let i = 2; i < bars.length - 2; i++) {
    if (h[i] >= Math.max(h[i - 1], h[i - 2], h[i + 1], h[i + 2])) pivots.push(h[i]);
    if (l[i] <= Math.min(l[i - 1], l[i - 2], l[i + 1], l[i + 2])) pivots.push(l[i]);
  }
  pivots.sort((a, b) => a - b);
  const clusters: Level[] = [];
  for (const p of pivots) {
    const last = clusters[clusters.length - 1];
    if (last && p - last.price <= atrNow * 0.5) {
      last.price = (last.price * last.touches + p) / (last.touches + 1);
      last.touches++;
    } else clusters.push({ price: p, touches: 1 });
  }
  const strong = clusters.filter((x) => x.touches >= 2);
  const pool = strong.length >= 4 ? strong : clusters;
  return {
    supports: pool.filter((x) => x.price < price).sort((a, b) => b.price - a.price).slice(0, 3),
    resistances: pool.filter((x) => x.price > price).sort((a, b) => a.price - b.price).slice(0, 3),
  };
}

/** Probability that a lognormal price path touches `barrier` at least once within T (reflection principle). */
export function touchProbability(spot: number, barrier: number, muAnnual: number, sigmaAnnual: number, years: number): number {
  if (barrier <= 0 || spot <= 0 || years <= 0 || sigmaAnnual <= 0) return 0;
  const b = Math.log(barrier / spot);
  if (b === 0) return 1;
  const nu = muAnnual - (sigmaAnnual * sigmaAnnual) / 2;
  const s = sigmaAnnual * Math.sqrt(years);
  const sign = b > 0 ? 1 : -1;
  const p = normCdf((-sign * b + sign * nu * years) / s) + Math.exp((2 * nu * b) / (sigmaAnnual * sigmaAnnual)) * normCdf((-sign * b - sign * nu * years) / s);
  return Math.min(1, Math.max(0, p));
}

export type Scenario = { label: string; price: number; pct: number; pnl: number; probability: number };

export type HorizonAnalysis = {
  horizonDays: number;
  tradingDays: number;
  price: number;
  volAnnualPct: number;
  /** Shrunk annual drift used by the model (%). */
  driftAnnualPct: number;
  /** Median and mean expected change over the horizon (%). */
  medianPct: number;
  expectedMovePct: number;
  range68: [number, number];
  range95: [number, number];
  probUp: number;
  scenarios: Scenario[];
  levels: { supports: Level[]; resistances: Level[] };
  targets: { price: number; label: string; touch: number }[];
  signals: { rating: string; techScore: number; rsi: number; trendPct: number; momentumPct: number; atrPct: number };
  stance: "bullish" | "bearish" | "neutral";
  reasons: string[];
};

/**
 * @param daily Daily bars (at least ~60) for volatility, drift and technicals.
 * @param levelBars Bars matching the horizon (15m for intraday, daily, weekly) for support/resistance.
 * @param quantity Position size in units, for P&L. Negative means short.
 */
export function analyzeHorizon(daily: Candle[], levelBars: Candle[], price: number, calendarDays: number, quantity: number, crypto: boolean): HorizonAnalysis | null {
  const closes = daily.map((c) => c.close).filter((x) => x > 0);
  if (closes.length < 30 || !(price > 0)) return null;
  const perDay = crypto ? 365 : 252;
  const sigmaDaily = barVolatility(closes);
  const sigma = sigmaDaily * Math.sqrt(perDay);

  // Historical drift is very noisy, so shrink it hard and add a small, capped technical tilt.
  const r = logReturns(closes).slice(-252);
  const histMu = (r.reduce((s, x) => s + x, 0) / Math.max(1, r.length)) * perDay;
  const tech = technicalSummary(daily);
  const techScore = tech?.score ?? 0;
  const mu = Math.max(-0.3, Math.min(0.3, histMu * 0.25 + techScore * 0.1 + 0.02));

  const tDays = tradingDaysIn(calendarDays, crypto);
  const T = tDays / perDay;
  const m = (mu - (sigma * sigma) / 2) * T;
  const s = sigma * Math.sqrt(T);
  const at = (z: number) => price * Math.exp(m + z * s);

  const scenarioDefs: [string, number, number][] = [
    ["Bull case (90th percentile)", 1.2816, 0.1],
    ["Base case (median)", 0, 0.5],
    ["Bear case (10th percentile)", -1.2816, 0.1],
  ];
  const scenarios = scenarioDefs.map(([label, z, probability]) => {
    const p = at(z);
    return { label, price: p, pct: (p / price - 1) * 100, pnl: (p - price) * quantity, probability };
  });

  const levelSource = levelBars.length >= 15 ? levelBars : daily;
  const levels = supportResistance(levelSource, price);
  const targets = [
    ...levels.resistances.slice(0, 2).map((x, i) => ({ price: x.price, label: `Resistance ${i + 1}` })),
    ...levels.supports.slice(0, 2).map((x, i) => ({ price: x.price, label: `Support ${i + 1}` })),
  ].map((x) => ({ ...x, touch: touchProbability(price, x.price, mu, sigma, T) }));

  const h = daily.map((c) => c.high);
  const l = daily.map((c) => c.low);
  const rsi = ta.rsi(closes, 14).filter(Number.isFinite).pop() ?? 50;
  const sma50 = ta.sma(closes, 50).filter(Number.isFinite).pop() ?? price;
  const atrNow = ta.atr(h, l, daily.map((c) => c.close), 14).filter(Number.isFinite).pop() ?? 0;
  const momentum = closes.length > 21 ? (closes[closes.length - 1] / closes[closes.length - 21] - 1) * 100 : 0;
  const probUp = 1 - normCdf(-m / s);

  const reasons: string[] = [];
  reasons.push(`Volatility is ${(sigma * 100).toFixed(0)}% a year, so a typical ${calendarDays < 2 ? "session" : `${calendarDays}-day`} move is about ±${(s * 100).toFixed(1)}%.`);
  reasons.push(`${tech?.rating ?? "Neutral"} on the technical gauge (${tech?.counts.buy ?? 0} buy, ${tech?.counts.sell ?? 0} sell signals).`);
  reasons.push(price > sma50 ? `Price is ${((price / sma50 - 1) * 100).toFixed(1)}% above its 50-day average (uptrend).` : `Price is ${((1 - price / sma50) * 100).toFixed(1)}% below its 50-day average (downtrend).`);
  if (rsi >= 70) reasons.push(`RSI ${rsi.toFixed(0)} is overbought; pullbacks are more common from here.`);
  else if (rsi <= 30) reasons.push(`RSI ${rsi.toFixed(0)} is oversold; bounces are common but not guaranteed.`);
  if (levels.resistances[0]) reasons.push(`Nearest resistance ${((levels.resistances[0].price / price - 1) * 100).toFixed(1)}% above, support ${levels.supports[0] ? `${((1 - levels.supports[0].price / price) * 100).toFixed(1)}% below` : "not found nearby"}.`);

  return {
    horizonDays: calendarDays,
    tradingDays: tDays,
    price,
    volAnnualPct: sigma * 100,
    driftAnnualPct: mu * 100,
    medianPct: (Math.exp(m) - 1) * 100,
    expectedMovePct: (Math.exp(mu * T) - 1) * 100,
    range68: [at(-1), at(1)],
    range95: [at(-1.96), at(1.96)],
    probUp,
    scenarios,
    levels,
    targets,
    signals: { rating: tech?.rating ?? "Neutral", techScore, rsi, trendPct: (price / sma50 - 1) * 100, momentumPct: momentum, atrPct: price ? (atrNow / price) * 100 : 0 },
    stance: probUp > 0.55 && techScore > 0.1 ? "bullish" : probUp < 0.45 && techScore < -0.1 ? "bearish" : "neutral",
    reasons,
  };
}

// ---------------------------------------------------------------- Options

export type OptionKind = "call" | "put";

export type OptionInput = {
  kind: OptionKind;
  side: "buy" | "sell";
  spot: number;
  strike: number;
  /** Calendar days to expiry. */
  days: number;
  /** Annual implied volatility as a fraction (0.3 = 30%). */
  vol: number;
  /** Annual risk-free rate as a fraction. */
  rate: number;
  contracts: number;
  /** Units per contract (100 for US equity options, the lot size in India). */
  multiplier: number;
  /** Premium per unit; defaults to the model price. */
  premium?: number;
};

export type OptionResult = {
  theoretical: number;
  premium: number;
  delta: number;
  gamma: number;
  /** Per calendar day, per unit. */
  theta: number;
  /** Per 1 vol point, per unit. */
  vega: number;
  breakeven: number;
  maxProfit: number | null;
  maxLoss: number | null;
  probProfit: number;
  probItm: number;
  cost: number;
  payoff: { price: number; pnl: number }[];
};

/** Black-Scholes price for a European option (no dividends). */
export function blackScholes(kind: OptionKind, S: number, K: number, T: number, r: number, v: number): number {
  if (T <= 0 || v <= 0) return Math.max(0, kind === "call" ? S - K : K - S);
  const d1 = (Math.log(S / K) + (r + (v * v) / 2) * T) / (v * Math.sqrt(T));
  const d2 = d1 - v * Math.sqrt(T);
  return kind === "call" ? S * normCdf(d1) - K * Math.exp(-r * T) * normCdf(d2) : K * Math.exp(-r * T) * normCdf(-d2) - S * normCdf(-d1);
}

/** Probability that S_T ends above `level` under a lognormal with drift `mu`. */
const probAbove = (S: number, level: number, mu: number, v: number, T: number) =>
  level <= 0 ? 1 : normCdf((Math.log(S / level) + (mu - (v * v) / 2) * T) / (v * Math.sqrt(T)));

export function analyzeOption(o: OptionInput): OptionResult {
  const T = Math.max(o.days, 0.01) / 365;
  const { spot: S, strike: K, vol: v, rate: r } = o;
  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + (v * v) / 2) * T) / (v * sqrtT);
  const d2 = d1 - v * sqrtT;
  const call = o.kind === "call";
  const theoretical = blackScholes(o.kind, S, K, T, r, v);
  const premium = o.premium && o.premium > 0 ? o.premium : theoretical;
  const units = o.contracts * o.multiplier;
  const sign = o.side === "buy" ? 1 : -1;

  const delta = call ? normCdf(d1) : normCdf(d1) - 1;
  const gamma = normPdf(d1) / (S * v * sqrtT);
  const thetaYear = call
    ? -(S * normPdf(d1) * v) / (2 * sqrtT) - r * K * Math.exp(-r * T) * normCdf(d2)
    : -(S * normPdf(d1) * v) / (2 * sqrtT) + r * K * Math.exp(-r * T) * normCdf(-d2);
  const vega = (S * normPdf(d1) * sqrtT) / 100;

  const breakeven = call ? K + premium : K - premium;
  const pnlAt = (p: number) => sign * ((call ? Math.max(0, p - K) : Math.max(0, K - p)) - premium) * units;
  const probItm = call ? probAbove(S, K, r, v, T) : 1 - probAbove(S, K, r, v, T);
  const aboveBe = probAbove(S, breakeven, r, v, T);
  const longWins = call ? aboveBe : 1 - aboveBe;
  const probProfit = o.side === "buy" ? longWins : 1 - longWins;

  const long = { maxProfit: call ? null : (K - premium) * units, maxLoss: premium * units };
  const maxProfit = o.side === "buy" ? long.maxProfit : premium * units;
  const maxLoss = o.side === "buy" ? long.maxLoss : call ? null : (K - premium) * units;

  const lo = Math.max(0, Math.min(S, K) * Math.exp(-2.5 * v * sqrtT));
  const hi = Math.max(S, K) * Math.exp(2.5 * v * sqrtT);
  const payoff = Array.from({ length: 61 }, (_, i) => {
    const p = lo + ((hi - lo) * i) / 60;
    return { price: p, pnl: pnlAt(p) };
  });

  return {
    theoretical,
    premium,
    delta: sign * delta,
    gamma: sign * gamma,
    theta: (sign * thetaYear) / 365,
    vega: sign * vega,
    breakeven,
    maxProfit,
    maxLoss,
    probProfit,
    probItm,
    cost: sign * premium * units,
    payoff,
  };
}

/** Strikes around spot at a sensible increment, for the strike picker. */
export function strikeLadder(spot: number, count = 11): number[] {
  const raw = spot * 0.025;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw) ?? raw;
  const atm = Math.round(spot / step) * step;
  const half = Math.floor(count / 2);
  return Array.from({ length: count }, (_, i) => Number((atm + (i - half) * step).toPrecision(10))).filter((x) => x > 0);
}
