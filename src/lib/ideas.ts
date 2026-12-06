import { getCandles, instrumentsFor, type MarketId } from "./market";
import { technicalSummary } from "./technicals";
import { predict } from "./predict";

export type Idea = {
  symbol: string;
  name: string;
  sector: string;
  score: number;
  direction: "bullish" | "bearish";
  rating: string;
  confidence: number;
  expectedMovePct: number;
  price: number;
  reasons: string[];
};

export type IdeasResult = { market: MarketId; generatedAt: number; breadthPct: number; scanned: number; bullish: Idea[]; bearish: Idea[]; source: "live" | "simulated" };

const TTL = 30 * 60_000;
const cache = new Map<string, { at: number; value: IdeasResult }>();

/**
 * Scans a market's instruments with the quant model and the technicals vote, then ranks the
 * strongest long and short setups. Educational: the reasons are shown so users can judge them.
 */
export async function computeIdeas(market: MarketId): Promise<IdeasResult> {
  const hit = cache.get(market);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const items = instrumentsFor(market);
  const ideas: Idea[] = [];
  let source: "live" | "simulated" = "simulated";
  let buys = 0;
  let scanned = 0;
  for (let i = 0; i < items.length; i += 8) {
    const batch = await Promise.all(items.slice(i, i + 8).map(async (inst) => ({ inst, data: await getCandles(inst.symbol, "1D") })));
    for (const { inst, data } of batch) {
      if (data.source === "live") source = "live";
      const candles = data.candles.slice(-400);
      const tech = technicalSummary(candles);
      const p = predict(candles, 5);
      if (!tech || !p) continue;
      scanned++;
      if (tech.score > 0.1) buys++;
      const quant = p.direction === "up" ? p.confidence : p.direction === "down" ? -p.confidence : 0;
      const score = 0.6 * tech.score + 0.4 * quant;
      const last = candles[candles.length - 1].close;
      const hi = Math.max(...candles.slice(-252).map((c) => c.high));
      const reasons = [
        `Technicals: ${tech.rating} (${tech.counts.buy} buy, ${tech.counts.sell} sell signals)`,
        p.reasons[0],
        `RSI(14) ${p.signals.rsi14.toFixed(0)} · 20-day momentum ${p.signals.momentum20Pct >= 0 ? "+" : ""}${p.signals.momentum20Pct.toFixed(1)}%`,
        `${((last / hi - 1) * 100).toFixed(1)}% from its 52-week high`,
      ];
      ideas.push({
        symbol: inst.symbol,
        name: inst.name,
        sector: inst.sector,
        score,
        direction: score >= 0 ? "bullish" : "bearish",
        rating: tech.rating,
        confidence: p.confidence,
        expectedMovePct: p.expectedMovePct,
        price: last,
        reasons,
      });
    }
  }
  const value: IdeasResult = {
    market,
    generatedAt: Date.now(),
    breadthPct: scanned ? (buys / scanned) * 100 : 0,
    scanned,
    bullish: ideas.filter((i) => i.score > 0.15).sort((a, b) => b.score - a.score).slice(0, 6),
    bearish: ideas.filter((i) => i.score < -0.15).sort((a, b) => a.score - b.score).slice(0, 6),
    source,
  };
  cache.set(market, { at: Date.now(), value });
  return value;
}
