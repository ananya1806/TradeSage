import { findInstrument, inferCurrency, inferType } from "./catalog";
import type { Candle, Quote, RangeId, Timeframe } from "./types";
import { RANGES, TIMEFRAMES } from "./types";

/**
 * Deterministic simulated feed, used only when the live feed is unreachable so the app keeps
 * working. Every result carries `source: "simulated"` and the UI labels it.
 */

export function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

export function simulatedBasePrice(symbol: string): number {
  const known = findInstrument(symbol);
  if (known) return known.basePrice;
  return 20 + (hashString(symbol) % 20000) / 100;
}

const BAR_COUNT: Record<Timeframe, number> = { "1m": 390, "5m": 400, "15m": 400, "1h": 500, "1D": 750, "1W": 400, "1M": 180 };

/** OHLCV bars ending at the current bar. The last close is anchored to the base price. */
export function simulatedCandles(symbol: string, tf: Timeframe, now = Date.now()): Candle[] {
  const { seconds } = TIMEFRAMES[tf];
  const n = BAR_COUNT[tf];
  const rand = mulberry32(hashString(`${symbol}|${tf}`));
  const sigma = 0.017 * Math.sqrt(seconds / 86_400) + 0.0004;
  const drift = 0.0003 * (seconds / 86_400);
  const steps = Array.from({ length: n }, () => Math.exp(drift - 0.5 * sigma * sigma + sigma * gaussian(rand)));
  const startPrice = simulatedBasePrice(symbol) / steps.reduce((a, s) => a * s, 1);
  const lastOpen = Math.floor(now / 1000 / seconds) * seconds;

  const out: Candle[] = [];
  let prev = startPrice;
  for (let i = 0; i < n; i++) {
    const close = prev * steps[i];
    const span = Math.abs(close - prev) + prev * sigma * 0.6 * rand();
    out.push({
      time: lastOpen - (n - 1 - i) * seconds,
      open: prev,
      high: Math.max(prev, close) + span * rand() * 0.5,
      low: Math.min(prev, close) - span * rand() * 0.5,
      close,
      volume: Math.round(1e5 + rand() * 4e6),
    });
    prev = close;
  }
  return out;
}

/** Simulated bars limited to a chart range, like the live feed's range parameter. */
export function simulatedRangeCandles(symbol: string, tf: Timeframe, range: RangeId, now = Date.now()): Candle[] {
  const all = simulatedCandles(symbol, tf, now);
  const days = RANGES[range].days;
  if (!days) return all;
  const cutoff = now / 1000 - days * 86_400;
  const kept = all.filter((c) => c.time >= cutoff);
  return kept.length >= 2 ? kept : all.slice(-2);
}

export function simulatedQuote(symbol: string, now = Date.now()): Quote {
  const days = simulatedCandles(symbol, "1D", now);
  const prev = days[days.length - 2].close;
  const last = days[days.length - 1].close;
  const wiggle = 1 + (mulberry32(hashString(`${symbol}:${Math.floor(now / 10_000)}`))() - 0.5) * 0.002;
  const price = last * wiggle;
  const closes = days.slice(-252).map((c) => c.close);
  const type = inferType(symbol);
  return {
    symbol,
    name: findInstrument(symbol)?.name ?? symbol,
    exchange: "Simulated",
    type,
    currency: inferCurrency(symbol),
    price,
    prevClose: prev,
    change: price - prev,
    changePct: ((price - prev) / prev) * 100,
    open: days[days.length - 1].open,
    dayHigh: Math.max(days[days.length - 1].high, price),
    dayLow: Math.min(days[days.length - 1].low, price),
    volume: days[days.length - 1].volume,
    week52High: Math.max(...closes),
    week52Low: Math.min(...closes),
    marketState: "open",
    marketTime: now,
    asOf: now,
    source: "simulated",
  };
}
