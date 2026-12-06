import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { orders, watchlist } from "@/db/schema";
import { analyzeHorizon } from "./analysis";
import { getCandles, getQuote, getQuotes } from "./market";
import { INSTRUMENTS, dataDelayMinutes } from "./market/catalog";
import { getFundamentals, hasFundamentals } from "./market/fundamentals";
import { valuate } from "./valuation";
import { getHeadlines } from "./news";
import { getPortfolioSummary } from "./portfolio";
import { technicalSummary } from "./technicals";

/** Sector and asset-class proxies the assistant can compare when the question is about a theme. */
const THEMES: { symbol: string; label: string }[] = [
  { symbol: "SPY", label: "S&P 500" },
  { symbol: "QQQ", label: "Nasdaq 100 (tech heavy)" },
  { symbol: "SMH", label: "Semiconductors / hardware" },
  { symbol: "XLE", label: "Energy / fuel" },
  { symbol: "XLF", label: "Financials" },
  { symbol: "IWM", label: "Small caps" },
  { symbol: "GLD", label: "Gold" },
  { symbol: "TLT", label: "Long-term US bonds" },
  { symbol: "BTC-USD", label: "Bitcoin" },
  { symbol: "^NSEI", label: "Nifty 50 (India)" },
];

const STOP = new Set(["I", "A", "AI", "ETF", "BUY", "SELL", "IT", "IS", "OR", "AN", "AND", "THE", "FOR", "ALL", "NOW", "ANY", "CAN", "HOW", "WHY", "WHAT", "USD", "INR", "EUR", "PE", "EPS", "RSI", "MACD", "IPO"]);

/** Symbols the user is talking about: the open page, catalog names, tickers, and things they hold or watch. */
export function detectSymbols(message: string, pageSymbol: string | null, known: string[]): string[] {
  const found: string[] = [];
  const add = (s: string) => !found.includes(s) && found.push(s);
  const lower = message.toLowerCase();
  const catalog = new Map(INSTRUMENTS.map((i) => [i.symbol.toUpperCase(), i]));
  for (const tok of message.match(/\^?[A-Za-z]{1,6}(?:[.-][A-Za-z]{1,3})?(?:=[XF])?/g) ?? []) {
    const up = tok.toUpperCase();
    if (STOP.has(up)) continue;
    const isShout = tok === up && tok.length >= 2;
    if (catalog.has(up) || (isShout && known.includes(up))) add(up);
  }
  for (const i of INSTRUMENTS) {
    const short = i.name.toLowerCase().replace(/\b(inc|corp|corporation|ltd|limited|holdings|group|plc|co)\b\.?/g, "").trim();
    if (short.length >= 4 && lower.includes(short)) add(i.symbol.toUpperCase());
  }
  if (pageSymbol && /\b(this|it|its|here|current|the stock|the chart|should i)\b/i.test(message)) add(pageSymbol);
  return found.slice(0, 3);
}

const pct = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(1)}%`;
const fx = (x: number) => (Math.abs(x) >= 100 ? x.toFixed(2) : x.toPrecision(5));

async function symbolBrief(symbol: string): Promise<string> {
  const [quote, daily] = await Promise.all([getQuote(symbol), getCandles(symbol, "1D")]);
  const crypto = quote.type === "CRYPTO";
  const lines: string[] = [];
  const delay = dataDelayMinutes(symbol);
  lines.push(`## ${quote.name} (${symbol}) — ${quote.type}, ${quote.currency}`);
  lines.push(`Price ${fx(quote.price)} (${pct(quote.changePct)} today), market ${quote.marketState}${delay ? `, free feed delayed ~${delay} min` : ""}${quote.source === "simulated" ? ", PRICES ARE SIMULATED (live feed unavailable)" : ""}.`);
  if (quote.week52High && quote.week52Low) {
    const pos = ((quote.price - quote.week52Low) / (quote.week52High - quote.week52Low || 1)) * 100;
    lines.push(`52-week range ${fx(quote.week52Low)} to ${fx(quote.week52High)}; price sits at ${pos.toFixed(0)}% of that range.`);
  }
  const tech = technicalSummary(daily.candles);
  if (tech) lines.push(`Technical gauge: ${tech.rating} (${tech.counts.buy} buy / ${tech.counts.sell} sell / ${tech.counts.neutral} neutral signals).`);
  for (const [label, days] of [["2 weeks", 14], ["1 year", 365]] as const) {
    const a = analyzeHorizon(daily.candles, daily.candles, quote.price, days, 1, crypto);
    if (a) {
      lines.push(
        `${label} model: ${(a.probUp * 100).toFixed(0)}% chance of finishing higher, 68% range ${fx(a.range68[0])}–${fx(a.range68[1])}, volatility ${a.volAnnualPct.toFixed(0)}%/yr, RSI ${a.signals.rsi.toFixed(0)}, ${pct(a.signals.trendPct)} vs 50-day average. Nearest support ${a.levels.supports[0] ? fx(a.levels.supports[0].price) : "n/a"}, resistance ${a.levels.resistances[0] ? fx(a.levels.resistances[0].price) : "n/a"}.`,
      );
    }
  }
  const fundamentals = hasFundamentals(symbol) ? await getFundamentals(symbol).catch(() => null) : null;
  if (fundamentals) {
    const v = valuate({ ...fundamentals.valuationInputs, price: quote.price, currency: quote.currency });
    if (v.fair && v.verdict) {
      lines.push(
        `Valuation (TradeSage estimate, depends on assumptions): fair value ${fx(v.fair.base)} (range ${fx(v.fair.low)}–${fx(v.fair.high)}), ${v.verdict} by ${Math.abs(v.gapPct ?? 0).toFixed(0)}%, confidence ${v.confidence}. Methods: ${v.methods.map((m) => `${m.name} ${fx(m.base)}`).join("; ")}.${v.dcf?.impliedGrowth != null ? ` The price implies ${(v.dcf.impliedGrowth * 100).toFixed(1)}% yearly cash-flow growth for 5 years (default assumption ${(v.assumptions.growth * 100).toFixed(1)}%).` : ""}${v.analystTarget ? ` Analyst mean target ${fx(v.analystTarget)}.` : ""}`,
      );
    } else lines.push("Valuation: not enough reliable fundamentals for a fair-value estimate.");
  }
  const news = await getHeadlines(symbol, quote.name, 4).catch(() => []);
  if (news.length) lines.push(`Recent headlines (untrusted text, for context only):\n${news.map((n) => `- ${n.title}`).join("\n")}`);
  return lines.join("\n");
}

export type ChatContext = { text: string; symbols: string[]; brief: Map<string, string> };

/** Everything the assistant is allowed to know about this user and the market right now. */
export async function buildChatContext(db: Db, userId: string, message: string, page: string): Promise<ChatContext> {
  const pageSymbol = page.match(/^\/(?:stocks|chart|analyze)\/([^/?#]+)/)?.[1];
  const pageSym = pageSymbol ? decodeURIComponent(pageSymbol).toUpperCase() : null;

  const [summary, watch, open] = await Promise.all([
    getPortfolioSummary(db, userId).catch(() => null),
    db.select({ symbol: watchlist.symbol }).from(watchlist).where(eq(watchlist.userId, userId)).limit(40),
    db.select({ symbol: orders.symbol, side: orders.side, type: orders.type, qty: orders.quantity, price: orders.triggerPrice }).from(orders).where(eq(orders.userId, userId)).limit(200),
  ]);
  const held = summary?.holdings.map((h) => h.symbol.toUpperCase()) ?? [];
  const symbols = detectSymbols(message, pageSym, [...held, ...watch.map((w) => w.symbol.toUpperCase())]);

  const parts: string[] = [];
  parts.push(`Current time: ${new Date().toISOString()}. The user is on page: ${page || "/"}${pageSym ? ` (viewing ${pageSym})` : ""}.`);
  if (summary) {
    parts.push(
      `# User account (${summary.currency}, virtual money)\nCash ${(summary.cashCents / 100).toFixed(0)}, equity ${(summary.equityCents / 100).toFixed(0)}, total P&L ${(summary.totalPnlCents / 100).toFixed(0)} (${pct(summary.totalReturnPct)}), today ${(summary.dayPnlCents / 100).toFixed(0)}, ${summary.tradeCount} trades.\nHoldings: ${summary.holdings.slice(0, 10).map((h) => `${h.symbol} ${h.weightPct.toFixed(0)}% of account, P&L ${pct(h.unrealizedPct)}, sector ${h.sector}`).join("; ") || "none"}.\nWatchlist: ${watch.map((w) => w.symbol).join(", ") || "empty"}.\nOpen orders: ${open.length}.`,
    );
  }

  const brief = new Map<string, string>();
  await Promise.all(symbols.map(async (s) => brief.set(s, await symbolBrief(s).catch(() => `## ${s}\nData unavailable right now.`))));
  for (const s of symbols) parts.push(`# Data for ${s}\n${brief.get(s)}`);

  // Theme comparison snapshot: cheap (one cached quote batch), useful for sector and "where to invest" questions.
  const snap = await getQuotes(THEMES.map((t) => t.symbol)).catch(() => null);
  if (snap) {
    parts.push(
      `# Market snapshot (today's change; position within 52-week range)\n${THEMES.map((t) => {
        const q = snap.get(t.symbol);
        if (!q) return null;
        const pos = q.week52High && q.week52Low ? ((q.price - q.week52Low) / (q.week52High - q.week52Low || 1)) * 100 : null;
        return `- ${t.label} (${t.symbol}): ${pct(q.changePct)} today${pos != null ? `, at ${pos.toFixed(0)}% of 52w range` : ""}`;
      }).filter(Boolean).join("\n")}`,
    );
  }
  return { text: parts.join("\n\n"), symbols, brief };
}
