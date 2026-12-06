/**
 * Prices are floats in the instrument's own currency (major units, e.g. 1.0832 for EURUSD).
 * Money balances elsewhere in the app are integer minor units in the account currency.
 */
export type Candle = {
  /** Unix time in seconds (bar open). */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type PriceSource = "live" | "simulated";
export type MarketState = "open" | "pre" | "post" | "closed";
export type InstrumentType = "EQUITY" | "ETF" | "INDEX" | "CRYPTO" | "FX" | "FUTURE" | "FUND";

export type Quote = {
  symbol: string;
  name: string;
  exchange: string;
  type: InstrumentType;
  currency: string;
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  open: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  volume: number | null;
  week52High: number | null;
  week52Low: number | null;
  marketState: MarketState;
  /** Exchange time of the last price, ms since epoch. */
  marketTime: number;
  /** When we produced this quote, ms since epoch. */
  asOf: number;
  source: PriceSource;
};

/**
 * Why a symbol could not be priced. "unknown": the data source says it doesn't exist (a typo, a
 * delisted or made-up name), so it must never be shown, traded or analysed. "unavailable": the
 * source could not be reached, so we can't tell; real prices are never invented for those.
 */
export class SymbolError extends Error {
  constructor(
    readonly code: "unknown" | "unavailable",
    readonly symbol: string,
  ) {
    super(code === "unknown" ? `"${symbol}" isn't a listed instrument we can find, so it can't be viewed, traded or analysed.` : `Market data for ${symbol} is temporarily unavailable. Please try again in a moment.`);
    this.name = "SymbolError";
  }
}

export type Timeframe = "1m" | "5m" | "15m" | "1h" | "1D" | "1W" | "1M";

export const TIMEFRAMES: Record<Timeframe, { interval: string; range: string; seconds: number; label: string }> = {
  "1m": { interval: "1m", range: "5d", seconds: 60, label: "1m" },
  "5m": { interval: "5m", range: "1mo", seconds: 300, label: "5m" },
  "15m": { interval: "15m", range: "1mo", seconds: 900, label: "15m" },
  "1h": { interval: "60m", range: "6mo", seconds: 3600, label: "1H" },
  "1D": { interval: "1d", range: "5y", seconds: 86_400, label: "1D" },
  "1W": { interval: "1wk", range: "10y", seconds: 604_800, label: "1W" },
  "1M": { interval: "1mo", range: "max", seconds: 2_592_000, label: "1M" },
};

export function isTimeframe(v: string): v is Timeframe {
  return v in TIMEFRAMES;
}

/** How far back a chart looks. Each range limits the data, so a 1D chart can never scroll into yesterday. */
export type RangeId = "1D" | "5D" | "1M" | "3M" | "6M" | "1Y" | "3Y" | "5Y" | "ALL";

export const RANGES: Record<RangeId, { label: string; name: string; yahoo: string; days: number | null; intervals: Timeframe[]; defaultTf: Timeframe }> = {
  "1D": { label: "1D", name: "1 day", yahoo: "1d", days: 1, intervals: ["1m", "5m", "15m", "1h"], defaultTf: "5m" },
  "5D": { label: "5D", name: "5 days", yahoo: "5d", days: 5, intervals: ["1m", "5m", "15m", "1h"], defaultTf: "15m" },
  "1M": { label: "1M", name: "1 month", yahoo: "1mo", days: 31, intervals: ["5m", "15m", "1h", "1D"], defaultTf: "1h" },
  "3M": { label: "3M", name: "3 months", yahoo: "3mo", days: 92, intervals: ["1h", "1D", "1W"], defaultTf: "1D" },
  "6M": { label: "6M", name: "6 months", yahoo: "6mo", days: 183, intervals: ["1D", "1W"], defaultTf: "1D" },
  "1Y": { label: "1Y", name: "1 year", yahoo: "1y", days: 366, intervals: ["1D", "1W"], defaultTf: "1D" },
  "3Y": { label: "3Y", name: "3 years", yahoo: "5y", days: 1096, intervals: ["1D", "1W", "1M"], defaultTf: "1W" },
  "5Y": { label: "5Y", name: "5 years", yahoo: "5y", days: 1827, intervals: ["1D", "1W", "1M"], defaultTf: "1W" },
  ALL: { label: "All", name: "all time", yahoo: "max", days: null, intervals: ["1W", "1M"], defaultTf: "1M" },
};

export const RANGE_ORDER: RangeId[] = ["1D", "5D", "1M", "3M", "6M", "1Y", "3Y", "5Y", "ALL"];

export function isRange(v: string): v is RangeId {
  return v in RANGES;
}

export type SearchResult = { symbol: string; name: string; exchange: string; type: InstrumentType };
