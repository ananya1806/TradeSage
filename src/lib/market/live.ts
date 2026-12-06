import type { Candle, InstrumentType, MarketState, Quote, RangeId, SearchResult, Timeframe } from "./types";
import { RANGES, TIMEFRAMES } from "./types";
import { findInstrument, inferType } from "./catalog";

/**
 * Yahoo Finance public endpoints: free and keyless, covering US, India, China, HK, Japan, Europe,
 * crypto, forex, futures and indices. They are unofficial with no SLA, so every function returns
 * null on failure and the caller falls back.
 */
const BASE = "https://query1.finance.yahoo.com";
const SEARCH = "https://query2.finance.yahoo.com/v1/finance/search";
const TIMEOUT_MS = 4000;
const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; TradeSage/2.0)", Accept: "application/json" };

type Period = { start: number; end: number };
type ChartMeta = {
  currency?: string;
  symbol: string;
  exchangeName?: string;
  fullExchangeName?: string;
  instrumentType?: string;
  longName?: string;
  shortName?: string;
  regularMarketPrice?: number;
  regularMarketTime?: number;
  regularMarketDayHigh?: number;
  regularMarketDayLow?: number;
  regularMarketVolume?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  chartPreviousClose?: number;
  previousClose?: number;
  currentTradingPeriod?: { pre?: Period; regular?: Period; post?: Period };
};
type ChartResult = {
  meta: ChartMeta;
  timestamp?: number[];
  indicators: { quote: Array<{ open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }> };
};

/** Returned when the data source positively says the symbol does not exist (as opposed to being down). */
export const NOT_FOUND = "notfound" as const;

async function fetchChart(symbol: string, range: string, interval: string): Promise<ChartResult | typeof NOT_FOUND | null> {
  const url = `${BASE}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false`;
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (res.status === 404) return NOT_FOUND;
  if (!res.ok) return null;
  const json = (await res.json()) as { chart?: { result?: ChartResult[] | null; error?: { code?: string } | null } };
  const result = json.chart?.result?.[0];
  if (result) return result;
  return json.chart?.error?.code === "Not Found" ? NOT_FOUND : null;
}

/** London prices come in pence (GBp), Johannesburg in cents (ZAc), Tel Aviv in agorot (ILA). */
function normalizeCurrency(currency: string | undefined): { currency: string; divisor: number } {
  if (currency === "GBp") return { currency: "GBP", divisor: 100 };
  if (currency === "ZAc") return { currency: "ZAR", divisor: 100 };
  if (currency === "ILA") return { currency: "ILS", divisor: 100 };
  return { currency: currency ?? "USD", divisor: 1 };
}

const TYPE_MAP: Record<string, InstrumentType> = {
  EQUITY: "EQUITY", ETF: "ETF", INDEX: "INDEX", CRYPTOCURRENCY: "CRYPTO", CURRENCY: "FX", FUTURE: "FUTURE", MUTUALFUND: "FUND",
};

function marketStateOf(meta: ChartMeta, type: InstrumentType, nowSec: number): MarketState {
  if (type === "CRYPTO") return "open";
  const p = meta.currentTradingPeriod;
  const within = (x?: Period) => !!x && nowSec >= x.start && nowSec < x.end;
  if (within(p?.regular)) return "open";
  if (within(p?.pre)) return "pre";
  if (within(p?.post)) return "post";
  return "closed";
}

export async function fetchLiveQuote(symbol: string): Promise<Quote | typeof NOT_FOUND | null> {
  try {
    // range=1d makes chartPreviousClose the prior session's close (a 5d range would not).
    const r = await fetchChart(symbol, "1d", "1d");
    if (r === NOT_FOUND) return NOT_FOUND;
    const meta = r?.meta;
    if (!meta || meta.regularMarketPrice == null) return null;
    const { currency, divisor } = normalizeCurrency(meta.currency);
    const d = (v: number | null | undefined) => (v == null ? null : v / divisor);
    const price = meta.regularMarketPrice / divisor;
    const prevClose = (meta.chartPreviousClose ?? meta.previousClose ?? meta.regularMarketPrice) / divisor;
    const type = TYPE_MAP[meta.instrumentType ?? ""] ?? inferType(symbol);
    const known = findInstrument(symbol);
    return {
      symbol,
      name: known?.name ?? meta.longName ?? meta.shortName ?? symbol,
      exchange: meta.fullExchangeName ?? meta.exchangeName ?? "",
      type,
      currency,
      price,
      prevClose,
      change: price - prevClose,
      changePct: prevClose ? ((price - prevClose) / prevClose) * 100 : 0,
      open: d(r.indicators.quote[0]?.open?.[0]),
      dayHigh: d(meta.regularMarketDayHigh),
      dayLow: d(meta.regularMarketDayLow),
      volume: meta.regularMarketVolume ?? null,
      week52High: d(meta.fiftyTwoWeekHigh),
      week52Low: d(meta.fiftyTwoWeekLow),
      marketState: marketStateOf(meta, type, Date.now() / 1000),
      marketTime: (meta.regularMarketTime ?? Date.now() / 1000) * 1000,
      asOf: Date.now(),
      source: "live",
    };
  } catch {
    return null;
  }
}

export async function fetchLiveCandles(symbol: string, tf: Timeframe, rangeId?: RangeId): Promise<Candle[] | typeof NOT_FOUND | null> {
  try {
    const { interval } = TIMEFRAMES[tf];
    const range = rangeId ? RANGES[rangeId].yahoo : TIMEFRAMES[tf].range;
    const r = await fetchChart(symbol, range, interval);
    if (r === NOT_FOUND) return NOT_FOUND;
    const q = r?.indicators.quote[0];
    if (!r?.timestamp || !q) return null;
    const { divisor } = normalizeCurrency(r.meta.currency);
    const out: Candle[] = [];
    let lastTime = -1;
    r.timestamp.forEach((time, i) => {
      const c = q.close[i];
      if (c == null || time <= lastTime) return;
      const o = q.open[i] ?? c;
      out.push({
        time,
        open: o / divisor,
        high: (q.high[i] ?? Math.max(o, c)) / divisor,
        low: (q.low[i] ?? Math.min(o, c)) / divisor,
        close: c / divisor,
        volume: q.volume[i] ?? 0,
      });
      lastTime = time;
    });
    // 3Y comes from a 5-year download, so trim it to the window that was asked for.
    const days = rangeId ? RANGES[rangeId].days : null;
    const cutoff = days ? Date.now() / 1000 - days * 86_400 : 0;
    const trimmed = cutoff ? out.filter((c) => c.time >= cutoff) : out;
    return trimmed.length ? trimmed : null;
  } catch {
    return null;
  }
}

export async function fetchLiveSearch(query: string): Promise<SearchResult[] | null> {
  try {
    const url = `${SEARCH}?q=${encodeURIComponent(query)}&quotesCount=12&newsCount=0&listsCount=0`;
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (!res.ok) return null;
    const json = (await res.json()) as { quotes?: Array<{ symbol?: string; shortname?: string; longname?: string; exchDisp?: string; quoteType?: string }> };
    return (json.quotes ?? [])
      .filter((q) => q.symbol && q.quoteType && TYPE_MAP[q.quoteType])
      .map((q) => ({
        symbol: q.symbol!,
        name: q.longname ?? q.shortname ?? q.symbol!,
        exchange: q.exchDisp ?? "",
        type: TYPE_MAP[q.quoteType!],
      }));
  } catch {
    return null;
  }
}

/** Daily bars between two dates (inclusive), for historical scenarios. */
export async function fetchLiveRange(symbol: string, from: Date, to: Date): Promise<Candle[] | null> {
  try {
    const p1 = Math.floor(from.getTime() / 1000);
    const p2 = Math.floor(to.getTime() / 1000) + 86_400;
    const url = `${BASE}/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=1d&includePrePost=false`;
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS * 2), cache: "no-store" });
    if (!res.ok) return null;
    const json = (await res.json()) as { chart?: { result?: ChartResult[] | null } };
    const r = json.chart?.result?.[0];
    const q = r?.indicators.quote[0];
    if (!r?.timestamp || !q) return null;
    const { divisor } = normalizeCurrency(r.meta.currency);
    const out: Candle[] = [];
    r.timestamp.forEach((time, i) => {
      const c = q.close[i];
      if (c == null) return;
      const o = q.open[i] ?? c;
      out.push({ time, open: o / divisor, high: (q.high[i] ?? Math.max(o, c)) / divisor, low: (q.low[i] ?? Math.min(o, c)) / divisor, close: c / divisor, volume: q.volume[i] ?? 0 });
    });
    return out.length ? out : null;
  } catch {
    return null;
  }
}
