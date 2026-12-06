import type { MarketState, Quote } from "./market/types";

/** Compact quote shape sent to browsers. */
export type LiveQuote = {
  s: string;
  n: string;
  p: number;
  pc: number;
  cp: number;
  cur: string;
  st: MarketState;
  t: number;
  src: "live" | "simulated";
  h: number | null;
  l: number | null;
  v: number | null;
};

export function toLive(q: Quote): LiveQuote {
  return { s: q.symbol, n: q.name, p: q.price, pc: q.prevClose, cp: q.changePct, cur: q.currency, st: q.marketState, t: q.marketTime, src: q.source, h: q.dayHigh, l: q.dayLow, v: q.volume };
}
