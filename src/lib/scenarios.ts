import type { Candle } from "./market/types";

export type Scenario = {
  id: string;
  title: string;
  period: string;
  blurb: string;
  from: string;
  to: string;
  currency: string;
  startingCash: number;
  benchmark: { symbol: string; name: string };
  symbols: { symbol: string; name: string; fractional?: boolean }[];
};

export const SCENARIOS: Scenario[] = [
  {
    id: "covid-2020", title: "COVID crash & rebound", period: "Feb – Aug 2020", from: "2020-02-03", to: "2020-08-31", currency: "USD", startingCash: 100_000,
    blurb: "The fastest bear market in history: the S&P 500 fell 34% in 23 trading days, then staged a record recovery. Do you panic, buy the dip, or sit it out?",
    benchmark: { symbol: "SPY", name: "S&P 500 (SPY)" },
    symbols: [{ symbol: "SPY", name: "S&P 500 ETF" }, { symbol: "QQQ", name: "Nasdaq 100 ETF" }, { symbol: "AAPL", name: "Apple" }, { symbol: "MSFT", name: "Microsoft" }, { symbol: "AMZN", name: "Amazon" }, { symbol: "ZM", name: "Zoom" }, { symbol: "BA", name: "Boeing" }, { symbol: "JPM", name: "JPMorgan" }, { symbol: "XOM", name: "Exxon Mobil" }, { symbol: "GLD", name: "Gold ETF" }],
  },
  {
    id: "gfc-2008", title: "Global financial crisis", period: "Aug 2008 – Jun 2009", from: "2008-08-01", to: "2009-06-30", currency: "USD", startingCash: 100_000,
    blurb: "Lehman Brothers collapses, banks need bailouts and the S&P 500 falls more than 50% from its peak before bottoming in March 2009.",
    benchmark: { symbol: "SPY", name: "S&P 500 (SPY)" },
    symbols: [{ symbol: "SPY", name: "S&P 500 ETF" }, { symbol: "AAPL", name: "Apple" }, { symbol: "MSFT", name: "Microsoft" }, { symbol: "JPM", name: "JPMorgan" }, { symbol: "BAC", name: "Bank of America" }, { symbol: "C", name: "Citigroup" }, { symbol: "GE", name: "General Electric" }, { symbol: "XOM", name: "Exxon Mobil" }, { symbol: "WMT", name: "Walmart" }, { symbol: "GLD", name: "Gold ETF" }],
  },
  {
    id: "bull-2021", title: "The 2021 everything rally", period: "Jan – Nov 2021", from: "2021-01-04", to: "2021-11-30", currency: "USD", startingCash: 100_000,
    blurb: "Stimulus, meme stocks and crypto mania. Bitcoin doubles, GameStop squeezes and growth stocks fly. Can you ride momentum without getting burned?",
    benchmark: { symbol: "SPY", name: "S&P 500 (SPY)" },
    symbols: [{ symbol: "SPY", name: "S&P 500 ETF" }, { symbol: "QQQ", name: "Nasdaq 100 ETF" }, { symbol: "TSLA", name: "Tesla" }, { symbol: "NVDA", name: "NVIDIA" }, { symbol: "AMD", name: "AMD" }, { symbol: "GME", name: "GameStop" }, { symbol: "AAPL", name: "Apple" }, { symbol: "BTC-USD", name: "Bitcoin", fractional: true }, { symbol: "ETH-USD", name: "Ethereum", fractional: true }],
  },
  {
    id: "bear-2022", title: "2022 rate-hike bear market", period: "Jan – Dec 2022", from: "2022-01-03", to: "2022-12-30", currency: "USD", startingCash: 100_000,
    blurb: "Inflation hits 9% and the Fed hikes at the fastest pace in decades. Tech and crypto crash while energy soars. Rotation is everything.",
    benchmark: { symbol: "SPY", name: "S&P 500 (SPY)" },
    symbols: [{ symbol: "SPY", name: "S&P 500 ETF" }, { symbol: "QQQ", name: "Nasdaq 100 ETF" }, { symbol: "META", name: "Meta" }, { symbol: "NFLX", name: "Netflix" }, { symbol: "NVDA", name: "NVIDIA" }, { symbol: "XOM", name: "Exxon Mobil" }, { symbol: "CVX", name: "Chevron" }, { symbol: "TLT", name: "20Y Treasury ETF" }, { symbol: "GLD", name: "Gold ETF" }, { symbol: "BTC-USD", name: "Bitcoin", fractional: true }],
  },
  {
    id: "dotcom-2000", title: "Dot-com bust", period: "Mar 2000 – Mar 2001", from: "2000-03-01", to: "2001-03-30", currency: "USD", startingCash: 100_000,
    blurb: "The Nasdaq peaks and then loses more than half its value. Profitless internet stocks collapse while old-economy names hold up.",
    benchmark: { symbol: "QQQ", name: "Nasdaq 100 (QQQ)" },
    symbols: [{ symbol: "QQQ", name: "Nasdaq 100 ETF" }, { symbol: "SPY", name: "S&P 500 ETF" }, { symbol: "MSFT", name: "Microsoft" }, { symbol: "CSCO", name: "Cisco" }, { symbol: "INTC", name: "Intel" }, { symbol: "ORCL", name: "Oracle" }, { symbol: "AMZN", name: "Amazon" }, { symbol: "KO", name: "Coca-Cola" }, { symbol: "XOM", name: "Exxon Mobil" }],
  },
  {
    id: "india-2020", title: "India: crash to record highs", period: "Feb – Dec 2020", from: "2020-02-03", to: "2020-12-31", currency: "INR", startingCash: 1_000_000,
    blurb: "The Nifty 50 drops almost 40% in the lockdown panic, then ends the year at an all-time high. Trade India's largest companies in rupees.",
    benchmark: { symbol: "^NSEI", name: "Nifty 50" },
    symbols: [{ symbol: "NIFTYBEES.NS", name: "Nifty 50 ETF" }, { symbol: "RELIANCE.NS", name: "Reliance" }, { symbol: "TCS.NS", name: "TCS" }, { symbol: "INFY.NS", name: "Infosys" }, { symbol: "HDFCBANK.NS", name: "HDFC Bank" }, { symbol: "ICICIBANK.NS", name: "ICICI Bank" }, { symbol: "ITC.NS", name: "ITC" }, { symbol: "SUNPHARMA.NS", name: "Sun Pharma" }],
  },
];

export const findScenario = (id: string) => SCENARIOS.find((s) => s.id === id);

export type ScenarioTrade = { day: number; symbol: string; side: "buy" | "sell"; quantity: number };
export type ScenarioReport = {
  finalValue: number;
  returnPct: number;
  benchmarkPct: number;
  maxDrawdownPct: number;
  trades: number;
  cashDaysPct: number;
  values: number[];
  notes: string[];
  /** State after the last replayed day. */
  cash: number;
  holdings: Record<string, number>;
  /** Trades that were accepted, in order. */
  accepted: ScenarioTrade[];
};

/** Close price of each symbol for each benchmark trading day, carrying forward over gaps. */
export function alignCloses(days: number[], histories: Record<string, Candle[]>): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [symbol, candles] of Object.entries(histories)) {
    const byDay = new Map(candles.map((c) => [Math.floor(c.time / 86_400), c.close]));
    let last = candles[0]?.close ?? 0;
    out[symbol] = days.map((d) => {
      const c = byDay.get(Math.floor(d / 86_400));
      if (c != null) last = c;
      return last;
    });
  }
  return out;
}

/**
 * Replays a player's trades against historical closes with the same rules as the client:
 * fills at that day's close, no shorting, no overspending. Invalid trades are skipped, so a
 * tampered submission can never produce a better result than an honest one.
 */
export function replayScenario(s: Scenario, closes: Record<string, number[]>, nDays: number, trades: ScenarioTrade[]): ScenarioReport {
  let cash = s.startingCash;
  const qty: Record<string, number> = {};
  const values: number[] = [];
  const allowed = new Map(s.symbols.map((x) => [x.symbol, x]));
  const sorted = [...trades].sort((a, b) => a.day - b.day).slice(0, 2000);
  let ti = 0;
  let executed = 0;
  let cashDays = 0;
  const accepted: ScenarioTrade[] = [];
  const notes: string[] = [];
  const bench = closes[s.benchmark.symbol] ?? [];
  let benchPeak = bench[0] ?? 0;
  let boughtDip = false;
  let soldNearLow = false;

  for (let d = 0; d < nDays; d++) {
    if (bench[d] > benchPeak) benchPeak = bench[d];
    const drawdown = benchPeak ? bench[d] / benchPeak - 1 : 0;
    while (ti < sorted.length && sorted[ti].day <= d) {
      const t = sorted[ti++];
      const inst = allowed.get(t.symbol);
      const px = closes[t.symbol]?.[d];
      if (t.day !== d || !inst || !px || !(t.quantity > 0) || (!inst.fractional && !Number.isInteger(t.quantity))) continue;
      const amount = px * t.quantity;
      if (t.side === "buy") {
        if (amount > cash + 1e-6) continue;
        cash -= amount;
        qty[t.symbol] = (qty[t.symbol] ?? 0) + t.quantity;
        if (drawdown < -0.15) boughtDip = true;
      } else {
        if ((qty[t.symbol] ?? 0) + 1e-9 < t.quantity) continue;
        cash += amount;
        qty[t.symbol] -= t.quantity;
        if (drawdown < -0.2) soldNearLow = true;
      }
      executed++;
      accepted.push(t);
    }
    const value = cash + Object.entries(qty).reduce((a, [sym, q]) => a + q * (closes[sym]?.[d] ?? 0), 0);
    if (cash / value > 0.5) cashDays++;
    values.push(value);
  }

  let peak = values[0] ?? s.startingCash;
  let maxDd = 0;
  for (const v of values) {
    peak = Math.max(peak, v);
    maxDd = Math.min(maxDd, v / peak - 1);
  }
  const finalValue = values[values.length - 1] ?? s.startingCash;
  const returnPct = (finalValue / s.startingCash - 1) * 100;
  const benchmarkPct = bench.length ? (bench[bench.length - 1] / bench[0] - 1) * 100 : 0;
  const cashDaysPct = nDays ? (cashDays / nDays) * 100 : 100;

  if (executed === 0) notes.push("You didn't trade at all. Sitting out is a decision too, but the point of the scenario is to practise acting under pressure.");
  if (returnPct > benchmarkPct + 2) notes.push(`You beat the ${s.benchmark.name} by ${(returnPct - benchmarkPct).toFixed(1)} points. Check whether that came from one big bet or from consistent decisions.`);
  else if (executed > 0) notes.push(`You trailed the ${s.benchmark.name} by ${(benchmarkPct - returnPct).toFixed(1)} points. Simply holding the index would have done better, a common outcome even for professionals.`);
  if (soldNearLow) notes.push("You sold while the market was more than 20% below its peak. Selling into panic often locks in losses right before rebounds.");
  if (boughtDip) notes.push("You bought while the market was in a deep drawdown. Buying fear takes discipline; size those buys so you can survive further falls.");
  if (cashDaysPct > 60 && executed > 0) notes.push(`You were mostly in cash on ${cashDaysPct.toFixed(0)}% of days. Cash protects in crashes but misses rebounds.`);
  if (maxDd < -25) notes.push(`Your portfolio fell ${Math.abs(maxDd * 100).toFixed(0)}% from its peak at the worst point. Diversifying or using stop-losses limits that pain.`);

  return { finalValue, returnPct, benchmarkPct, maxDrawdownPct: maxDd * 100, trades: executed, cashDaysPct, values, notes, cash, holdings: qty, accepted };
}
