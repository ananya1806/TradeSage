import type { Candle } from "./market/types";

/**
 * Transparent statistical model. It blends trend (SMA20 vs SMA50), 20-day momentum scaled by
 * volatility, and a mild RSI mean-reversion term. The output is a directional call with a
 * target, not financial advice. Every component is returned so users can see why.
 */

export type Signals = {
  last: number;
  sma20: number;
  sma50: number;
  momentum20Pct: number;
  dailyVolPct: number;
  annualVolPct: number;
  rsi14: number;
};

export type Prediction = {
  direction: "up" | "down" | "flat";
  confidence: number;
  basePrice: number;
  targetPrice: number;
  horizonDays: number;
  expectedMovePct: number;
  signals: Signals;
  reasons: string[];
  model: "quant-v1";
};

const MIN_CANDLES = 50;
const fmtP = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: v < 10 ? 4 : 2 });
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function computeSignals(candles: Candle[]): Signals | null {
  if (candles.length < MIN_CANDLES) return null;
  const closes = candles.map((c) => c.close);
  const last = closes[closes.length - 1];
  const sma20 = mean(closes.slice(-20));
  const sma50 = mean(closes.slice(-50));
  const momentum20 = last / closes[closes.length - 21] - 1;

  const returns = closes.slice(1).map((c, i) => c / closes[i] - 1);
  const recent = returns.slice(-20);
  const m = mean(recent);
  const dailyVol = Math.sqrt(mean(recent.map((r) => (r - m) ** 2)));

  let gains = 0;
  let losses = 0;
  for (const r of returns.slice(-14)) {
    if (r >= 0) gains += r;
    else losses -= r;
  }
  const rs = losses === 0 ? 100 : gains / losses;
  const rsi14 = 100 - 100 / (1 + rs);

  return {
    last,
    sma20,
    sma50,
    momentum20Pct: momentum20 * 100,
    dailyVolPct: dailyVol * 100,
    annualVolPct: dailyVol * Math.sqrt(252) * 100,
    rsi14,
  };
}

export function predictFromSignals(signals: Signals, horizonDays = 5): Omit<Prediction, "basePrice" | "model"> {
  const trend = clamp((signals.sma20 / signals.sma50 - 1) * 10, -1, 1);
  const dailyVol = Math.max(signals.dailyVolPct / 100, 0.0005);
  const zMomentum = clamp(signals.momentum20Pct / 100 / (dailyVol * Math.sqrt(20)), -1, 1);
  const meanReversion = clamp((50 - signals.rsi14) / 25, -1, 1);

  const score = 0.4 * trend + 0.4 * zMomentum + 0.2 * meanReversion;
  const direction: Prediction["direction"] = score > 0.2 ? "up" : score < -0.2 ? "down" : "flat";
  const expectedMovePct = score * dailyVol * Math.sqrt(horizonDays) * 0.5 * 100;
  const target = signals.last * (1 + expectedMovePct / 100);
  const confidence = clamp(0.35 + Math.abs(score) * 0.4 - clamp(signals.annualVolPct / 400, 0, 0.2), 0.3, 0.8);

  const reasons: string[] = [];
  reasons.push(
    signals.sma20 > signals.sma50
      ? `20-day average (${fmtP(signals.sma20)}) is above the 50-day (${fmtP(signals.sma50)}): uptrend.`
      : `20-day average (${fmtP(signals.sma20)}) is below the 50-day (${fmtP(signals.sma50)}): downtrend.`,
  );
  reasons.push(
    `20-day momentum is ${signals.momentum20Pct >= 0 ? "+" : ""}${signals.momentum20Pct.toFixed(1)}% with annualised volatility of ${signals.annualVolPct.toFixed(0)}%.`,
  );
  if (signals.rsi14 >= 70) reasons.push(`RSI(14) is ${signals.rsi14.toFixed(0)}: overbought, which often precedes pullbacks.`);
  else if (signals.rsi14 <= 30) reasons.push(`RSI(14) is ${signals.rsi14.toFixed(0)}: oversold, which often precedes rebounds.`);
  else reasons.push(`RSI(14) is ${signals.rsi14.toFixed(0)}: neither overbought nor oversold.`);

  return {
    direction,
    confidence: Math.round(confidence * 100) / 100,
    targetPrice: target,
    horizonDays,
    expectedMovePct: Math.round(expectedMovePct * 100) / 100,
    signals,
    reasons,
  };
}

export function predict(candles: Candle[], horizonDays = 5): Prediction | null {
  const signals = computeSignals(candles);
  if (!signals) return null;
  const base = predictFromSignals(signals, horizonDays);
  return {
    ...base,
    basePrice: candles[candles.length - 1].close,
    model: "quant-v1",
  };
}

/** Whether a predicted direction was right, given the realised price. */
export function evaluateOutcome(direction: "up" | "down" | "flat", basePrice: number, resolvedPrice: number): "hit" | "miss" {
  const change = (resolvedPrice - basePrice) / basePrice;
  if (direction === "up") return change > 0 ? "hit" : "miss";
  if (direction === "down") return change < 0 ? "hit" : "miss";
  return Math.abs(change) < 0.01 ? "hit" : "miss";
}
