import * as ta from "./indicators";
import type { Candle } from "./market/types";

export type Vote = "buy" | "sell" | "neutral";
export type Rating = "Strong sell" | "Sell" | "Neutral" | "Buy" | "Strong buy";
export type TechRow = { name: string; value: number; vote: Vote };
export type Technicals = { rating: Rating; score: number; movingAverages: TechRow[]; oscillators: TechRow[]; counts: Record<Vote, number> };

const last = (s: number[]) => s[s.length - 1];
const prev = (s: number[]) => s[s.length - 2];

function rate(score: number): Rating {
  if (score > 0.5) return "Strong buy";
  if (score > 0.1) return "Buy";
  if (score < -0.5) return "Strong sell";
  if (score < -0.1) return "Sell";
  return "Neutral";
}

/**
 * Summary in the spirit of TradingView's Technicals gauge: each moving average votes buy when
 * price is above it, and each oscillator votes using its classic thresholds.
 */
export function technicalSummary(candles: Candle[]): Technicals | null {
  if (candles.length < 60) return null;
  const c = candles.map((x) => x.close);
  const h = candles.map((x) => x.high);
  const l = candles.map((x) => x.low);
  const price = last(c);

  const movingAverages: TechRow[] = [];
  for (const n of [10, 20, 50, 100, 200]) {
    for (const [name, fn] of [["EMA", ta.ema], ["SMA", ta.sma]] as const) {
      const v = last(fn(c, n));
      if (Number.isFinite(v)) movingAverages.push({ name: `${name} ${n}`, value: v, vote: price > v ? "buy" : price < v ? "sell" : "neutral" });
    }
  }

  const oscillators: TechRow[] = [];
  const rsi = ta.rsi(c, 14);
  oscillators.push({ name: "RSI (14)", value: last(rsi), vote: last(rsi) < 30 && last(rsi) > prev(rsi) ? "buy" : last(rsi) > 70 && last(rsi) < prev(rsi) ? "sell" : "neutral" });
  const st = ta.stoch(h, l, c, 14, 3, 3);
  oscillators.push({ name: "Stochastic %K", value: last(st.k), vote: last(st.k) < 20 && last(st.k) > last(st.d) ? "buy" : last(st.k) > 80 && last(st.k) < last(st.d) ? "sell" : "neutral" });
  const cci = ta.cci(h, l, c, 20);
  oscillators.push({ name: "CCI (20)", value: last(cci), vote: last(cci) < -100 && last(cci) > prev(cci) ? "buy" : last(cci) > 100 && last(cci) < prev(cci) ? "sell" : "neutral" });
  const m = ta.macd(c);
  oscillators.push({ name: "MACD (12, 26)", value: last(m.macd), vote: last(m.macd) > last(m.signal) ? "buy" : last(m.macd) < last(m.signal) ? "sell" : "neutral" });
  const wr = ta.williamsR(h, l, c, 14);
  oscillators.push({ name: "Williams %R", value: last(wr), vote: last(wr) < -80 && last(wr) > prev(wr) ? "buy" : last(wr) > -20 && last(wr) < prev(wr) ? "sell" : "neutral" });
  const adx = ta.adx(h, l, c, 14);
  oscillators.push({ name: "ADX (14)", value: last(adx.adx), vote: last(adx.adx) > 20 ? (last(adx.plusDI) > last(adx.minusDI) ? "buy" : "sell") : "neutral" });
  const mom = ta.change(c, 10);
  oscillators.push({ name: "Momentum (10)", value: last(mom), vote: last(mom) > prev(mom) ? "buy" : last(mom) < prev(mom) ? "sell" : "neutral" });

  const all = [...movingAverages, ...oscillators].filter((r) => Number.isFinite(r.value));
  const counts = { buy: 0, sell: 0, neutral: 0 } as Record<Vote, number>;
  for (const r of all) counts[r.vote]++;
  const maScore = movingAverages.reduce((s, r) => s + (r.vote === "buy" ? 1 : r.vote === "sell" ? -1 : 0), 0) / Math.max(1, movingAverages.length);
  const oscScore = oscillators.reduce((s, r) => s + (r.vote === "buy" ? 1 : r.vote === "sell" ? -1 : 0), 0) / Math.max(1, oscillators.length);
  const score = (maScore + oscScore) / 2;
  return { rating: rate(score), score, movingAverages, oscillators, counts };
}

const num = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(2) : v.toFixed(2));

/** Plain-English meaning of one indicator and why it currently says buy, sell or neutral. */
export function explainSignal(row: TechRow, price: number): { what: string; why: string } {
  const v = row.value;
  const verdict = row.vote === "buy" ? "Buy" : row.vote === "sell" ? "Sell" : "Neutral";
  const ma = row.name.match(/^(EMA|SMA) (\d+)$/);
  if (ma) {
    const [, kind, n] = ma;
    const above = price > v;
    return {
      what: `The ${n}-day ${kind === "EMA" ? "exponential" : "simple"} moving average is the average closing price of the last ${n} days${kind === "EMA" ? ", weighting recent days more" : ""}. It acts as a moving "fair value" line for that time span.`,
      why: `The price (${num(price)}) is ${above ? "above" : "below"} this average (${num(v)}). ${above ? "Buyers have been paying more than the recent average, so this counts as Buy." : "Buyers have been paying less than the recent average, so this counts as Sell."}`,
    };
  }
  switch (row.name) {
    case "RSI (14)":
      return {
        what: "The Relative Strength Index scores how strongly the price has risen versus fallen over 14 days, from 0 to 100. Under 30 is called oversold, over 70 overbought.",
        why: row.vote === "buy" ? `RSI is ${num(v)}, below 30 and turning up, which often marks a bounce: Buy.` : row.vote === "sell" ? `RSI is ${num(v)}, above 70 and turning down, which often marks a pullback: Sell.` : `RSI is ${num(v)}. It only votes when it is below 30 and rising or above 70 and falling, so it is ${verdict}.`,
      };
    case "Stochastic %K":
      return {
        what: "Stochastic %K shows where today's close sits inside the last 14 days' high-to-low range, from 0 (at the low) to 100 (at the high).",
        why: row.vote === "buy" ? `%K is ${num(v)}, near the bottom of the range and rising above its signal line: Buy.` : row.vote === "sell" ? `%K is ${num(v)}, near the top of the range and falling below its signal line: Sell.` : `%K is ${num(v)}. A signal needs it below 20 and rising, or above 80 and falling, so it is ${verdict}.`,
      };
    case "CCI (20)":
      return {
        what: "The Commodity Channel Index measures how far the price has moved from its 20-day average, in units of typical deviation. Beyond ±100 is stretched.",
        why: row.vote === "buy" ? `CCI is ${num(v)}, stretched below -100 and turning up: Buy.` : row.vote === "sell" ? `CCI is ${num(v)}, stretched above +100 and turning down: Sell.` : `CCI is ${num(v)}. It votes only when stretched beyond ±100 and turning back, so it is ${verdict}.`,
      };
    case "MACD (12, 26)":
      return {
        what: "MACD is the gap between the 12-day and 26-day exponential averages. When it is above its 9-day signal line, short-term momentum is stronger than the longer trend.",
        why: row.vote === "buy" ? `MACD (${num(v)}) is above its signal line: upward momentum, Buy.` : row.vote === "sell" ? `MACD (${num(v)}) is below its signal line: downward momentum, Sell.` : `MACD (${num(v)}) is level with its signal line: ${verdict}.`,
      };
    case "Williams %R":
      return {
        what: "Williams %R is like an upside-down stochastic, from -100 to 0. Below -80 is oversold, above -20 overbought.",
        why: row.vote === "buy" ? `%R is ${num(v)}, oversold and rising: Buy.` : row.vote === "sell" ? `%R is ${num(v)}, overbought and falling: Sell.` : `%R is ${num(v)}, not at an extreme that is turning, so it is ${verdict}.`,
      };
    case "ADX (14)":
      return {
        what: "The Average Directional Index measures how strong a trend is, not its direction. Above 20 there is a real trend; the +DI and -DI lines say whether it points up or down.",
        why: row.vote === "neutral" ? `ADX is ${num(v)}, below 20: there is no clear trend, so it is Neutral.` : `ADX is ${num(v)}, above 20 so a trend exists, and it points ${row.vote === "buy" ? "up (+DI above -DI): Buy" : "down (-DI above +DI): Sell"}.`,
      };
    case "Momentum (10)":
      return {
        what: "Momentum is today's close minus the close 10 days ago. If it is growing, the price is accelerating in that direction.",
        why: `The 10-day change is ${num(v)} and ${row.vote === "buy" ? "rising versus yesterday: Buy." : row.vote === "sell" ? "falling versus yesterday: Sell." : "unchanged: Neutral."}`,
      };
    default:
      return { what: row.name, why: `Currently ${verdict}.` };
  }
}
