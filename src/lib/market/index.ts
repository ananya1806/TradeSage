import { SymbolError, type Candle, type Quote, type RangeId, type SearchResult, type Timeframe } from "./types";
import { NOT_FOUND, fetchLiveCandles, fetchLiveQuote, fetchLiveRange, fetchLiveSearch } from "./live";
import { hashString, mulberry32, simulatedBasePrice, simulatedCandles, simulatedQuote, simulatedRangeCandles } from "./simulated";
import { INDEX_INSTRUMENTS, INSTRUMENTS, MARKETS, findInstrument, inferMarket, inferType, type MarketId } from "./catalog";
import { sharedQuoteCache } from "./shared-cache";
import { emitMetric } from "../metrics";

export { INSTRUMENTS, INDEX_INSTRUMENTS, MARKETS, findInstrument, inferMarket, inferType };
export type { Candle, Quote, Timeframe, MarketId };
export { SymbolError };

const QUOTE_TTL_MS = 4_000;
const INTRADAY_TTL_MS = 15_000;
const DAILY_TTL_MS = 10 * 60_000;
/** After repeated live-feed failures, skip it briefly so pages never wait on a dead upstream. */
const LIVE_COOLDOWN_MS = 30_000;
const FAILURES_BEFORE_COOLDOWN = 3;
const MAX_CONCURRENCY = 8;
/** The shared cache is an optimisation: never let it hold up a quote for longer than this. */
const SHARED_CACHE_TIMEOUT_MS = 800;
/** How long the last real price may be shown after the feed stops answering (the same 90 s as the shared cache). */
const STALE_PRICE_MAX_MS = 90_000;

type Entry<T> = { value: T; expires: number };
const quoteCache = new Map<string, Entry<Quote>>();
const candleCache = new Map<string, Entry<{ candles: Candle[]; source: "live" | "simulated" }>>();
const inflight = new Map<string, Promise<Quote>>();
let failures = 0;
let liveDownUntil = 0;

/**
 * Accepts Yahoo-style symbols: AAPL, BRK-B, RELIANCE.NS, 0700.HK, 600519.SS, ^NSEI, EURUSD=X,
 * BTC-USD, GC=F. Anything else is rejected before it reaches the network.
 */
const SYMBOL_PATTERN = /^\^?[A-Z0-9]{1,12}([.-][A-Z0-9]{1,6}){0,2}(=[XF])?$/;

export function normalizeSymbol(input: string): string | null {
  let s: string;
  try {
    s = decodeURIComponent(input).trim().toUpperCase();
  } catch {
    return null;
  }
  return SYMBOL_PATTERN.test(s) ? s : null;
}

const liveAvailable = () => Date.now() >= liveDownUntil;
function recordResult(ok: boolean) {
  if (ok) {
    failures = 0;
    return;
  }
  if (++failures >= FAILURES_BEFORE_COOLDOWN) {
    liveDownUntil = Date.now() + LIVE_COOLDOWN_MS;
    failures = 0;
  }
}

/** Symbols the data source has said do not exist, remembered so typed-in junk can't hammer it. */
const unknownCache = new Map<string, number>();
const UNKNOWN_TTL_MS = 30 * 60_000;
const UNKNOWN_MAX = 500;

function markUnknown(symbol: string) {
  if (unknownCache.size >= UNKNOWN_MAX) unknownCache.clear();
  unknownCache.set(symbol, Date.now() + UNKNOWN_TTL_MS);
}

async function bestEffort<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("shared quote cache timed out")), SHARED_CACHE_TIMEOUT_MS); })]);
  } finally {
    clearTimeout(timer);
  }
}

function isKnownUnknown(symbol: string): boolean {
  const until = unknownCache.get(symbol);
  if (until == null) return false;
  if (until > Date.now()) return true;
  unknownCache.delete(symbol);
  return false;
}

/**
 * Latest quote. Prices are only ever real or, for the curated catalog while the feed is down, a
 * labelled simulation. A symbol the data source does not recognise throws SymbolError("unknown"),
 * and an unreachable source throws SymbolError("unavailable") for anything outside the catalog:
 * we never invent prices for names we cannot verify. Concurrent calls share one fetch. Lookups go
 * instance memory first, then the table shared by all instances (real prices up to 90 seconds old,
 * see quote-cache.ts), and only then the price feed.
 */
export async function getQuote(symbol: string): Promise<Quote> {
  const hit = quoteCache.get(symbol);
  if (hit && hit.expires > Date.now()) {
    emitMetric("QuoteLocalHit");
    return hit.value;
  }
  const known = !!findInstrument(symbol);
  if (!known && isKnownUnknown(symbol)) throw new SymbolError("unknown", symbol);
  const pending = inflight.get(symbol);
  if (pending) {
    emitMetric("QuoteLocalHit");
    return pending;
  }

  const p = (async () => {
    const shared = await sharedQuoteCache().catch(() => null);
    if (shared) {
      try {
        const cached = await bestEffort(shared.get(symbol));
        if (cached) {
          emitMetric("QuoteSharedHit");
          quoteCache.set(symbol, { value: cached, expires: Date.now() + QUOTE_TTL_MS });
          return cached;
        }
        emitMetric("QuoteSharedMiss");
      } catch {
        emitMetric("QuoteSharedError");
      }
    }
    let live: Awaited<ReturnType<typeof fetchLiveQuote>> = null;
    if (liveAvailable()) {
      emitMetric("QuoteUpstreamFetch");
      live = await fetchLiveQuote(symbol);
      // "Not found" is an answer, not a failure: it must not trip the outage breaker.
      recordResult(live !== null);
    }
    if (live === NOT_FOUND && !known) {
      markUnknown(symbol);
      throw new SymbolError("unknown", symbol);
    }
    let quote: Quote;
    if (live && live !== NOT_FOUND) quote = live;
    else if (hit && hit.value.source === "live" && Date.now() - hit.value.asOf <= STALE_PRICE_MAX_MS) quote = hit.value; // short upstream hiccup: keep the last real price, but only while it is recent
    else if (known) quote = simulatedQuote(symbol);
    else throw new SymbolError("unavailable", symbol);
    quoteCache.set(symbol, { value: quote, expires: Date.now() + (live && live !== NOT_FOUND ? QUOTE_TTL_MS : 15_000) });
    // Share only prices the feed just gave us, never a stale fallback or a simulation.
    if (shared && live && live !== NOT_FOUND) {
      try {
        await bestEffort(shared.put(quote));
      } catch {
        emitMetric("QuoteSharedError");
      }
    }
    return quote;
  })().finally(() => inflight.delete(symbol));
  inflight.set(symbol, p);
  return p;
}

export async function getQuotes(symbols: string[]): Promise<Map<string, Quote>> {
  const unique = [...new Set(symbols)];
  const out = new Map<string, Quote>();
  let i = 0;
  async function worker() {
    while (i < unique.length) {
      const s = unique[i++];
      // Symbols that can't be priced are left out; callers already cope with a missing quote.
      try {
        out.set(s, await getQuote(s));
      } catch (e) {
        if (!(e instanceof SymbolError)) throw e;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENCY, unique.length) }, worker));
  return out;
}

export async function getCandles(symbol: string, tf: Timeframe, range?: RangeId): Promise<{ candles: Candle[]; source: "live" | "simulated" }> {
  const key = `${symbol}|${tf}|${range ?? ""}`;
  const hit = candleCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;

  const known = !!findInstrument(symbol);
  if (!known && isKnownUnknown(symbol)) throw new SymbolError("unknown", symbol);
  let live: Awaited<ReturnType<typeof fetchLiveCandles>> = null;
  if (liveAvailable()) {
    live = await fetchLiveCandles(symbol, tf, range);
    recordResult(live !== null);
  }
  if (live === NOT_FOUND && !known) {
    markUnknown(symbol);
    throw new SymbolError("unknown", symbol);
  }
  const candles = live && live !== NOT_FOUND ? live : null;
  if (!candles && !known) throw new SymbolError("unavailable", symbol);
  const value = candles ? { candles, source: "live" as const } : { candles: range ? simulatedRangeCandles(symbol, tf, range) : simulatedCandles(symbol, tf), source: "simulated" as const };
  const intraday = tf === "1m" || tf === "5m" || tf === "15m" || tf === "1h";
  candleCache.set(key, { value, expires: Date.now() + (intraday ? INTRADAY_TTL_MS : DAILY_TTL_MS) });
  return value;
}

/** Daily closes for the last `days` calendar days (used by analytics and predictions). */
export async function getDailyCandles(symbol: string, days: number) {
  const { candles, source } = await getCandles(symbol, "1D");
  const cutoff = Date.now() / 1000 - days * 86_400;
  return { candles: candles.filter((c) => c.time >= cutoff), source };
}

const searchCache = new Map<string, Entry<SearchResult[]>>();

/** Global symbol search: live Yahoo search when reachable, plus the curated catalog. */
export async function searchSymbols(query: string): Promise<SearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  const key = q.toLowerCase();
  const hit = searchCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;

  const local: SearchResult[] = [...INSTRUMENTS, ...INDEX_INSTRUMENTS]
    .filter((i) => i.symbol.toLowerCase().includes(key) || i.name.toLowerCase().includes(key))
    .slice(0, 12)
    .map((i) => ({ symbol: i.symbol, name: i.name, exchange: MARKETS.find((m) => m.id === i.market)?.short ?? "", type: i.type }));
  const live = liveAvailable() ? await fetchLiveSearch(q) : null;
  const merged = new Map<string, SearchResult>();
  for (const r of [...(live ?? []), ...local]) if (!merged.has(r.symbol) && normalizeSymbol(r.symbol)) merged.set(r.symbol, r);
  const value = [...merged.values()].slice(0, 15);
  searchCache.set(key, { value, expires: Date.now() + 3_600_000 });
  return value;
}

export function instrumentsFor(market: MarketId) {
  return INSTRUMENTS.filter((i) => i.market === market);
}

const rangeCache = new Map<string, { candles: Candle[]; source: "live" | "simulated" }>();

/**
 * Daily bars for a fixed historical window. History never changes, so successful live results are
 * kept for the life of the server instance. Falls back to a labelled simulated series.
 */
export async function getHistoryRange(symbol: string, fromIso: string, toIso: string): Promise<{ candles: Candle[]; source: "live" | "simulated" }> {
  const key = `${symbol}|${fromIso}|${toIso}`;
  const hit = rangeCache.get(key);
  if (hit) return hit;
  const from = new Date(`${fromIso}T00:00:00Z`);
  const to = new Date(`${toIso}T00:00:00Z`);
  const live = liveAvailable() ? await fetchLiveRange(symbol, from, to) : null;
  if (live) {
    const value = { candles: live, source: "live" as const };
    rangeCache.set(key, value);
    return value;
  }
  // Simulated weekdays between the dates, seeded by symbol and window.
  const rand = mulberry32(hashString(`${key}|range`));
  const out: Candle[] = [];
  let price = simulatedBasePrice(symbol);
  for (let t = from.getTime(); t <= to.getTime(); t += 86_400_000) {
    const d = new Date(t).getUTCDay();
    if (d === 0 || d === 6) continue;
    const r = (rand() - 0.5) * 0.04;
    const open = price;
    price = Math.max(0.01, price * (1 + r));
    out.push({ time: Math.floor(t / 1000) + 14 * 3600, open, high: Math.max(open, price) * 1.005, low: Math.min(open, price) * 0.995, close: price, volume: 1e6 });
  }
  return { candles: out, source: "simulated" };
}
