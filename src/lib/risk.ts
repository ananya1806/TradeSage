/**
 * Portfolio risk analytics from a daily account-value series. Returns are time-weighted and
 * exclude deposits/withdrawals, so an admin top-up never looks like a gain. Risk-free rate = 0.
 */
export type RiskInput = { time: number; value: number; flow: number }[];
export type RiskMetrics = {
  days: number;
  totalReturnPct: number;
  annualVolPct: number;
  sharpe: number | null;
  maxDrawdownPct: number;
  beta: number | null;
  bestDayPct: number;
  worstDayPct: number;
};

const DAY = 86_400;

export function dailyReturns(series: RiskInput): { time: number; r: number }[] {
  const out: { time: number; r: number }[] = [];
  for (let i = 1; i < series.length; i++) {
    const prev = series[i - 1].value;
    if (prev <= 0) continue;
    out.push({ time: series[i].time, r: (series[i].value - prev - series[i].flow) / prev });
  }
  return out;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const std = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1));
};

/**
 * @param benchmark daily closes of a market index (e.g. SPY) keyed by unix seconds, for beta.
 */
export function riskMetrics(series: RiskInput, benchmark?: { time: number; close: number }[]): RiskMetrics | null {
  const rets = dailyReturns(series);
  if (rets.length < 5) return null;
  const rs = rets.map((x) => x.r);
  let idx = 1;
  let peak = 1;
  let maxDd = 0;
  for (const r of rs) {
    idx *= 1 + r;
    peak = Math.max(peak, idx);
    maxDd = Math.min(maxDd, idx / peak - 1);
  }
  // Calendar-day series (weekends included), so annualise with 365.
  const vol = std(rs) * Math.sqrt(365);
  const annualReturn = mean(rs) * 365;

  let beta: number | null = null;
  if (benchmark && benchmark.length > 2) {
    const byDay = new Map(benchmark.map((b) => [Math.floor(b.time / DAY), b.close]));
    const pairs: [number, number][] = [];
    let prevClose: number | undefined;
    let prevDay = -1;
    for (const x of rets) {
      const d = Math.floor(x.time / DAY);
      const c = byDay.get(d);
      if (c != null && prevClose != null && prevDay === d - 1) pairs.push([x.r, c / prevClose - 1]);
      if (c != null) {
        prevClose = c;
        prevDay = d;
      } else {
        prevDay = d; // a day without a market close breaks the pair chain
        prevClose = undefined;
      }
    }
    if (pairs.length >= 10) {
      const mp = mean(pairs.map((p) => p[0]));
      const mm = mean(pairs.map((p) => p[1]));
      const cov = pairs.reduce((a, [p, m]) => a + (p - mp) * (m - mm), 0) / (pairs.length - 1);
      const varM = pairs.reduce((a, [, m]) => a + (m - mm) ** 2, 0) / (pairs.length - 1);
      beta = varM > 0 ? cov / varM : null;
    }
  }

  return {
    days: rets.length,
    totalReturnPct: (idx - 1) * 100,
    annualVolPct: vol * 100,
    sharpe: vol > 1e-9 ? annualReturn / vol : null,
    maxDrawdownPct: maxDd * 100,
    beta,
    bestDayPct: Math.max(...rs) * 100,
    worstDayPct: Math.min(...rs) * 100,
  };
}

/** 0-100: 100 = perfectly spread. Uses the Herfindahl index of position weights. */
export function diversificationScore(weights: number[]): { score: number; effectiveHoldings: number } {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return { score: 0, effectiveHoldings: 0 };
  const hhi = weights.reduce((a, w) => a + (w / total) ** 2, 0);
  return { score: Math.round((1 - hhi) * 100), effectiveHoldings: Math.round((1 / hhi) * 10) / 10 };
}
