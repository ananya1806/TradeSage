import type { Candle } from "./market/types";

/**
 * Price forecast with measured accuracy.
 *
 * Design, from the evidence on what is and isn't predictable:
 *  - Volatility IS predictable (it clusters and mean-reverts), so the forecast range is the
 *    dependable part. We forecast it with a blend of EWMA close-to-close and Parkinson high-low
 *    volatility that mean-reverts to the 1-year level, then CALIBRATE the range on the stock's own
 *    past forecast errors (split-conformal style, using volatility-scaled residuals). Plain GARCH or
 *    normal-theory intervals tend to under-cover; empirical residual quantiles fix that.
 *  - Direction is only weakly predictable (Goyal and Welch; Moskowitz, Ooi and Pedersen find small
 *    but real 1 to 12 month momentum). So the expected move is mostly a small base drift plus a tilt
 *    from momentum, trend and short-term reversal, whose strength is learned per symbol from past
 *    data and shrunk hard toward a small prior, with a sign restriction (never negative skill).
 *  - Accuracy is never assumed. Every forecast is back-tested walk-forward on the symbol's own
 *    history, using only information available at each past date, and the results (direction hit
 *    rate versus the naive "always up" baseline, a Pesaran-Timmermann significance test, range
 *    coverage, error versus a no-change forecast) are returned with the forecast.
 *
 * Pure functions, no I/O: runs the same on the server and in tests.
 */

export type HorizonId = "1w" | "2w" | "1m";
export type AssetClass = "equity" | "crypto" | "fx" | "future";

/** Horizon in bars of daily data. Crypto trades every day, so its week is 7 bars. */
export function horizonBars(id: HorizonId, assetClass: AssetClass): number {
  const crypto = assetClass === "crypto";
  return id === "1w" ? (crypto ? 7 : 5) : id === "2w" ? (crypto ? 14 : 10) : crypto ? 30 : 21;
}

export const HORIZON_LABEL: Record<HorizonId, string> = { "1w": "1 week", "2w": "2 weeks", "1m": "1 month" };

export type Verdict = "Strong buy" | "Buy" | "Hold" | "Sell" | "Strong sell";
export type Reliability = "High" | "Medium" | "Low";

export type Accuracy = {
  /** False when there is too little history for an honest back-test. */
  validated: boolean;
  /** Independent (non-overlapping) past forecasts tested. */
  samples: number;
  /** Share of past forecasts whose direction was right, percent. */
  directionPct: number | null;
  /** Share of past forecasts you would have got right by always guessing the more common direction. */
  naivePct: number | null;
  /** One-sided p-value that the direction hits beat chance (Pesaran-Timmermann); null if undefined. */
  directionP: number | null;
  /** Correlation between forecast move and actual move (information coefficient). */
  correlation: number | null;
  /** How often the real price landed inside the 80% and 50% ranges (targets: 80 and 50). */
  coverage80Pct: number | null;
  coverage50Pct: number | null;
  /** Average error versus a "no change" forecast; positive means the model beat it. */
  errorSkillPct: number | null;
};

export type PathPoint = { k: number; median: number; lo50: number; hi50: number; lo80: number; hi80: number };

export type ForecastResult = {
  horizonId: HorizonId;
  /** Bars ahead (trading days; calendar days for crypto). */
  bars: number;
  price: number;
  /** Time of the last bar used (unix seconds). */
  asOf: number;
  /** Most likely (median) move, percent, and the price it implies. */
  expectedPct: number;
  targetPrice: number;
  range80: [number, number];
  range50: [number, number];
  probUp: number;
  /** Expected move divided by the typical move over the horizon. */
  edge: number;
  verdict: Verdict;
  reliability: Reliability;
  accuracy: Accuracy;
  /** Yearly volatility now, percent. */
  volatilityPct: number;
  drivers: { label: string; effect: "up" | "down" | "flat"; text: string }[];
  path: PathPoint[];
};

export type ForecastOptions = { horizonId: HorizonId; assetClass: AssetClass };

// ------------------------------------------------------------------ constants
const LAMBDA = 0.94; // RiskMetrics decay
const PHI = 0.97; // daily persistence of a volatility shock (half-life about 23 days)
const WARMUP = 252;
const BETA_PRIOR = 0.04;
const BETA_STRENGTH = 250;
const MAX_TILT = 0.25;
const RESIDUAL_WINDOW = 500;
const Z80 = 1.2816;
const Z50 = 0.6745;

const PRIOR_DAILY_DRIFT: Record<AssetClass, number> = { equity: 0.00025, crypto: 0.0003, fx: 0, future: 0.0001 };

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Standard normal CDF (Abramowitz and Stegun 7.1.26). */
function normCdf(x: number): number {
  const t = 1 / (1 + (0.3275911 * Math.abs(x)) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Linear-interpolated quantile of an ascending-sorted array. */
function quantileSorted(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const idx = clamp(p, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

const NORMAL_Q = { 0.1: -Z80, 0.25: -Z50, 0.75: Z50, 0.9: Z80 } as const;

/** Residual quantile: empirical when there are enough past residuals, blended toward normal when few. */
function calibratedQuantile(sorted: number[], p: 0.1 | 0.25 | 0.75 | 0.9): number {
  const normal = NORMAL_Q[p];
  if (sorted.length < 30) return normal;
  const w = Math.min(1, sorted.length / 250);
  return w * quantileSorted(sorted, p) + (1 - w) * normal;
}

/** P(z > x) from the empirical residuals, blended with the normal. */
function survival(sorted: number[], x: number): number {
  const normal = 1 - normCdf(x);
  if (sorted.length < 30) return normal;
  // sorted ascending: count of values greater than x via binary search
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  const emp = (sorted.length - lo) / sorted.length;
  const w = Math.min(1, sorted.length / 250);
  return w * emp + (1 - w) * normal;
}

// ------------------------------------------------------------------ model state
type Series = {
  n: number;
  close: number[];
  time: number[];
  /** Forecast quantities per bar index (valid from WARMUP). */
  sigma: number[]; // horizon std of log return
  mu: number[]; // expected log return over the horizon
  z: number[]; // standardised realised residual, valid for index <= n-1-h
  signal: number[];
  beta: number[];
  base: number[]; // baseline log drift over the horizon
  dailyNow: { cc: number; lr: number };
  parts: { mom: number; trend: number; rev: number }[];
  weights: { mom: number; trend: number; rev: number; high: number };
};

function build(candles: Candle[], bars: number, assetClass: AssetClass): Series | null {
  const c = candles.filter((x) => x.close > 0 && x.high > 0 && x.low > 0);
  const n = c.length;
  if (n < WARMUP + 40) return null;
  const close = c.map((x) => x.close);
  const time = c.map((x) => x.time);

  const r = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) r[i] = Math.log(close[i] / close[i - 1]);

  // Rolling sums for O(1) windows.
  const cumR2 = new Array<number>(n + 1).fill(0);
  const cumR = new Array<number>(n + 1).fill(0);
  const cumC = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) {
    cumR2[i + 1] = cumR2[i] + r[i] * r[i];
    cumR[i + 1] = cumR[i] + r[i];
    cumC[i + 1] = cumC[i] + close[i];
  }

  // EWMA variance of close-to-close and of Parkinson (high-low) returns.
  const ewma = new Array<number>(n).fill(0);
  const seed = Math.max(1e-8, (cumR2[21] - cumR2[1]) / 20);
  let cc = seed;
  let pk = seed;
  const PK = 1 / (4 * Math.LN2);
  for (let i = 1; i < n; i++) {
    cc = LAMBDA * cc + (1 - LAMBDA) * r[i] * r[i];
    const hl = Math.log(c[i].high / c[i].low);
    const pv = c[i].high >= c[i].low && hl > 0 ? PK * hl * hl : r[i] * r[i];
    pk = LAMBDA * pk + (1 - LAMBDA) * pv;
    ewma[i] = 0.5 * cc + 0.5 * pk;
  }
  const lr = (i: number) => Math.max(1e-8, (cumR2[i + 1] - cumR2[i + 1 - 252]) / 252);

  // Horizon-dependent signal weights: reversal matters more for short horizons, momentum for long ones.
  const w = Math.min(1, bars / 21);
  const wRev = 0.3 * (1 - w) + 0.02 * w; // short-term reversal fades out by one month
  const wMom = 0.25 + 0.2 * w;
  const wHigh = 0.15 + 0.1 * w; // nearness to the 52-week high (George and Hwang)
  const weights = { mom: wMom, rev: wRev, high: wHigh, trend: 1 - wRev - wMom - wHigh };

  const sigma = new Array<number>(n).fill(NaN);
  const base = new Array<number>(n).fill(NaN);
  const signal = new Array<number>(n).fill(0);
  const parts = new Array<{ mom: number; trend: number; rev: number }>(n);
  const geo = (PHI * (1 - Math.pow(PHI, bars))) / (1 - PHI);
  const priorDrift = PRIOR_DAILY_DRIFT[assetClass];

  for (let i = WARMUP; i < n; i++) {
    const L = lr(i);
    const v = Math.max(ewma[i], 0.2 * L);
    const V = Math.max(bars * L + (v - L) * geo, 0.3 * bars * L);
    sigma[i] = Math.sqrt(V);

    const lookback = Math.min(756, i);
    const sampleMean = (cumR[i + 1] - cumR[i + 1 - lookback]) / lookback;
    base[i] = clamp(0.8 * priorDrift + 0.2 * sampleMean, -0.0006, 0.0006) * bars;

    const mom = Math.log(close[i - 21] / close[i - 252]);
    const sMom = clamp(mom / (Math.sqrt(L) * Math.sqrt(231)), -2, 2);
    const r5 = Math.log(close[i] / close[i - 5]);
    const sRev = clamp(-r5 / (Math.sqrt(v) * Math.sqrt(5)), -2, 2);
    const sma50 = (cumC[i + 1] - cumC[i - 49]) / 50;
    const sTrend = clamp(Math.log(close[i] / sma50) / (Math.sqrt(L) * Math.sqrt(25)), -2, 2);
    let hi = close[i];
    for (let k = i - 251; k < i; k++) if (close[k] > hi) hi = close[k];
    const sHigh = clamp(Math.log(close[i] / hi) / (Math.sqrt(L) * Math.sqrt(60)) + 0.5, -2, 2);
    parts[i] = { mom: sMom, trend: sTrend, rev: sRev };
    signal[i] = weights.mom * sMom + weights.trend * sTrend + weights.rev * sRev + weights.high * sHigh;
  }

  // Walk-forward: tilt strength at i is learned only from windows already realised by i.
  const mu = new Array<number>(n).fill(NaN);
  const beta = new Array<number>(n).fill(BETA_PRIOR);
  const z = new Array<number>(n).fill(NaN);
  let A = 0;
  let B = 0;
  for (let i = WARMUP; i < n; i++) {
    const v0 = i - bars; // the window starting at v0 has just been realised
    if (v0 >= WARMUP) {
      const realised = Math.log(close[i] / close[v0]);
      const rz = (realised - base[v0]) / sigma[v0];
      A += signal[v0] * rz;
      B += signal[v0] * signal[v0];
    }
    const b = Math.max(0, (A + BETA_STRENGTH * BETA_PRIOR) / (B + BETA_STRENGTH));
    beta[i] = b;
    mu[i] = base[i] + clamp(b * signal[i], -MAX_TILT, MAX_TILT) * sigma[i];
    if (i + bars <= n - 1) {
      const realisedAhead = Math.log(close[i + bars] / close[i]);
      z[i] = (realisedAhead - mu[i]) / sigma[i];
    }
  }

  const L = lr(n - 1);
  return { n, close, time, sigma, mu, z, signal, beta, base, dailyNow: { cc: Math.max(ewma[n - 1], 0.2 * L), lr: L }, parts, weights };
}

// ------------------------------------------------------------------ evaluation
/** Sorted standardised residuals that were already known at origin T (windows ending by T). */
function residualsKnownAt(s: Series, T: number, bars: number): number[] {
  const hi = T - bars;
  const lo = Math.max(WARMUP, hi - RESIDUAL_WINDOW + 1);
  const out: number[] = [];
  for (let u = lo; u <= hi; u++) if (Number.isFinite(s.z[u])) out.push(s.z[u]);
  return out.sort((a, b) => a - b);
}

/** Pesaran-Timmermann one-sided p-value that directional hits beat chance; null when undefined. */
function pesaranTimmermann(pred: boolean[], actual: boolean[]): number | null {
  const n = pred.length;
  if (n < 10) return null;
  const px = pred.filter(Boolean).length / n;
  const py = actual.filter(Boolean).length / n;
  if (px === 0 || px === 1 || py === 0 || py === 1) return null;
  const P = pred.filter((p, i) => p === actual[i]).length / n;
  const Ps = py * px + (1 - py) * (1 - px);
  const varP = (Ps * (1 - Ps)) / n;
  const varPs = ((2 * py - 1) ** 2 * px * (1 - px)) / n + ((2 * px - 1) ** 2 * py * (1 - py)) / n + (4 * py * px * (1 - py) * (1 - px)) / (n * n);
  const denom = varP - varPs;
  if (!(denom > 0)) return null;
  return 1 - normCdf((P - Ps) / Math.sqrt(denom));
}

function correlation(a: number[], b: number[]): number | null {
  const n = a.length;
  if (n < 10) return null;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : null;
}

/** Walk-forward back-test on non-overlapping windows ending at the latest realised one. */
function backtest(s: Series, bars: number): Accuracy {
  const origins: number[] = [];
  for (let T = s.n - 1 - bars; T >= WARMUP + 60 + bars; T -= bars) origins.push(T);
  origins.reverse();
  if (origins.length < 20) {
    return { validated: false, samples: origins.length, directionPct: null, naivePct: null, directionP: null, correlation: null, coverage80Pct: null, coverage50Pct: null, errorSkillPct: null };
  }
  const pred: boolean[] = [];
  const actual: boolean[] = [];
  const mus: number[] = [];
  const reals: number[] = [];
  let in80 = 0;
  let in50 = 0;
  let errModel = 0;
  let errZero = 0;
  for (const T of origins) {
    const real = Math.log(s.close[T + bars] / s.close[T]);
    const sorted = residualsKnownAt(s, T, bars);
    const m = s.mu[T];
    const sg = s.sigma[T];
    const lo80 = m + calibratedQuantile(sorted, 0.1) * sg;
    const hi80 = m + calibratedQuantile(sorted, 0.9) * sg;
    const lo50 = m + calibratedQuantile(sorted, 0.25) * sg;
    const hi50 = m + calibratedQuantile(sorted, 0.75) * sg;
    if (real >= lo80 && real <= hi80) in80++;
    if (real >= lo50 && real <= hi50) in50++;
    pred.push(m >= 0);
    actual.push(real >= 0);
    mus.push(m);
    reals.push(real);
    errModel += Math.abs(real - m);
    errZero += Math.abs(real);
  }
  const n = origins.length;
  const up = actual.filter(Boolean).length / n;
  const hits = pred.filter((p, i) => p === actual[i]).length / n;
  return {
    validated: true,
    samples: n,
    directionPct: hits * 100,
    naivePct: Math.max(up, 1 - up) * 100,
    directionP: pesaranTimmermann(pred, actual),
    correlation: correlation(mus, reals),
    coverage80Pct: (in80 / n) * 100,
    coverage50Pct: (in50 / n) * 100,
    errorSkillPct: errZero > 0 ? (1 - errModel / errZero) * 100 : null,
  };
}

function reliabilityOf(a: Accuracy): Reliability {
  if (!a.validated || a.directionPct == null || a.naivePct == null || a.coverage80Pct == null) return "Low";
  const edge = a.directionPct - a.naivePct;
  const p = a.directionP;
  const cov = a.coverage80Pct;
  const corr = a.correlation ?? 0;
  // Real-data tests showed direction is only weakly predictable, so "High" demands strong, repeated evidence.
  if (a.samples >= 80 && p != null && p <= 0.01 && edge >= 4 && corr >= 0.08 && cov >= 74 && cov <= 86) return "High";
  if (a.samples >= 40 && ((p != null && p <= 0.15 && edge > 0) || corr >= 0.1) && cov >= 70 && cov <= 90) return "Medium";
  return "Low";
}

function verdictOf(edge: number, reliability: Reliability, expectedPct: number): Verdict {
  // A tiny move is never a "buy", however calm the stock: the label must match the number shown.
  if (Math.abs(expectedPct) < 0.4) return "Hold";
  const strong = reliability === "High" && Math.abs(expectedPct) >= 1;
  if (edge >= 0.18) return strong ? "Strong buy" : "Buy";
  if (edge >= 0.08) return "Buy";
  if (edge <= -0.18 && expectedPct <= -0.8) return strong ? "Strong sell" : "Sell";
  if (edge <= -0.14 && expectedPct <= -0.8) return "Sell"; // stocks drift up, so bearish calls need more evidence
  return "Hold";
}

/** Dates for the forecast path: weekends skipped unless the instrument trades every day. */
export function futureTimes(lastTime: number, bars: number, assetClass: AssetClass): number[] {
  const out = [lastTime];
  let t = lastTime;
  while (out.length <= bars) {
    t += 86_400;
    if (assetClass !== "crypto") {
      const dow = new Date(t * 1000).getUTCDay();
      if (dow === 0 || dow === 6) continue;
    }
    out.push(t);
  }
  return out;
}

const pctStr = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`;

function describeDrivers(s: Series, bars: number): ForecastResult["drivers"] {
  const i = s.n - 1;
  const p = s.parts[i];
  const out: ForecastResult["drivers"] = [];
  const mom = Math.log(s.close[i - 21] / s.close[i - 252]);
  const trend = Math.log(s.close[i] / ((s.close.slice(i - 49, i + 1).reduce((a, b) => a + b, 0)) / 50));
  const r5 = Math.log(s.close[i] / s.close[i - 5]);
  out.push({
    label: "12-month momentum",
    effect: p.mom > 0.25 ? "up" : p.mom < -0.25 ? "down" : "flat",
    text: `${pctStr(Math.exp(mom) - 1)} from a year ago to a month ago. Stocks that rose over the past year tend to keep drifting up for a few months; weak ones tend to keep lagging.`,
  });
  out.push({
    label: "Trend",
    effect: p.trend > 0.25 ? "up" : p.trend < -0.25 ? "down" : "flat",
    text: `Price is ${pctStr(Math.exp(trend) - 1)} versus its 50-day average, ${trend >= 0 ? "an uptrend" : "a downtrend"}.`,
  });
  out.push({
    label: "Last week",
    effect: p.rev > 0.25 ? "up" : p.rev < -0.25 ? "down" : "flat",
    text: `${pctStr(Math.exp(r5) - 1)} over the last 5 bars. Sharp one-week moves often partly reverse, so a drop slightly favours a bounce and a spike a pullback.`,
  });
  const b = s.beta[i];
  out.push({
    label: "How much these signals have mattered",
    effect: "flat",
    text: b < 0.01 ? "On this stock's own history the signals have shown no predictive value, so only a small base drift is used." : `On this stock's history the signals carried about ${(b * 100).toFixed(0)}% of a typical ${bars}-bar move per unit of strength (shrunk toward a cautious prior).`,
  });
  return out;
}

/**
 * Forecast for one symbol from its daily candles (oldest first, at least about 300 bars; five years
 * gives a proper back-test). Returns null when there isn't enough history for even a range.
 */
export function forecast(candles: Candle[], opts: ForecastOptions): ForecastResult | null {
  const bars = horizonBars(opts.horizonId, opts.assetClass);
  const s = build(candles, bars, opts.assetClass);
  if (!s) return null;
  const T = s.n - 1;
  const price = s.close[T];
  const sorted = residualsKnownAt(s, T, bars);
  const m = s.mu[T];
  const sg = s.sigma[T];
  const q10 = calibratedQuantile(sorted, 0.1);
  const q90 = calibratedQuantile(sorted, 0.9);
  const q25 = calibratedQuantile(sorted, 0.25);
  const q75 = calibratedQuantile(sorted, 0.75);

  const accuracy = backtest(s, bars);
  const reliability = reliabilityOf(accuracy);
  const edge = m / sg;

  // Cone: variance accumulates along the volatility term structure.
  const L = s.dailyNow.lr;
  const v = s.dailyNow.cc;
  const path: PathPoint[] = [];
  let cum = 0;
  const cumVar: number[] = [0];
  for (let k = 1; k <= bars; k++) {
    cum += Math.max(L + Math.pow(PHI, k) * (v - L), 0.3 * L);
    cumVar.push(cum);
  }
  const scale = sg / Math.sqrt(cumVar[bars]); // honour the calibrated horizon sigma exactly at k = bars
  for (let k = 0; k <= bars; k++) {
    const mk = (m * k) / bars;
    const sk = Math.sqrt(cumVar[k]) * scale;
    path.push({
      k,
      median: price * Math.exp(mk),
      lo50: price * Math.exp(mk + q25 * sk),
      hi50: price * Math.exp(mk + q75 * sk),
      lo80: price * Math.exp(mk + q10 * sk),
      hi80: price * Math.exp(mk + q90 * sk),
    });
  }
  const end = path[bars];
  const annual = Math.sqrt(s.dailyNow.cc) * Math.sqrt(opts.assetClass === "crypto" ? 365 : 252) * 100;

  return {
    horizonId: opts.horizonId,
    bars,
    price,
    asOf: s.time[T],
    expectedPct: (Math.exp(m) - 1) * 100,
    targetPrice: price * Math.exp(m),
    range80: [end.lo80, end.hi80],
    range50: [end.lo50, end.hi50],
    probUp: clamp(survival(sorted, -m / sg), 0.03, 0.97),
    edge,
    verdict: verdictOf(edge, reliability, (Math.exp(m) - 1) * 100),
    reliability,
    accuracy,
    volatilityPct: annual,
    drivers: describeDrivers(s, bars),
    path,
  };
}
