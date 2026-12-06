import { and, desc, eq, gte } from "drizzle-orm";
import type { Db } from "@/db";
import { positions, trades } from "@/db/schema";
import type { PortfolioSummary } from "./portfolio";
import type { RiskMetrics } from "./risk";
import { diversificationScore } from "./risk";

export type CoachCard = { tone: "good" | "warn" | "risk"; title: string; detail: string };

type TradeLite = { symbol: string; side: "buy" | "sell"; quantity: number; price: number; realizedPnlCents: number; createdAt: Date };

/**
 * Rules-based portfolio coach: concentration, diversification, idle cash, over-trading,
 * the disposition effect (selling winners quickly while holding losers), and risk.
 * Deterministic and explainable; the AI summary (optional) only rephrases these findings.
 */
export function coachCards(summary: PortfolioSummary, recent: TradeLite[], openSince: Map<string, Date>, risk: RiskMetrics | null): CoachCard[] {
  const cards: CoachCard[] = [];
  const invested = summary.holdings;

  if (!invested.length && !recent.length) {
    return [{ tone: "warn", title: "Make your first trade", detail: "You haven't placed a trade yet. Start small: buy a broad ETF such as SPY or NIFTYBEES.NS, then try a single stock to compare." }];
  }

  const cashPct = summary.equityCents ? (summary.cashCents / summary.equityCents) * 100 : 100;
  if (cashPct > 70) cards.push({ tone: "warn", title: `${cashPct.toFixed(0)}% of your account is cash`, detail: "Idle cash doesn't grow. If that's deliberate (you're waiting for an entry) set limit orders at the prices you want instead of watching the screen." });
  else if (cashPct < 3 && invested.length) cards.push({ tone: "warn", title: "Almost fully invested", detail: "With under 3% cash you can't act on new opportunities or average down without selling something first." });

  const top = invested[0];
  if (top && top.weightPct > 30) cards.push({ tone: "risk", title: `${top.symbol} is ${top.weightPct.toFixed(0)}% of your account`, detail: "A single position above 30% means one bad day for that company can sink the whole portfolio. Professionals rarely let one idea exceed 10-20%." });

  const sectorWeights = new Map<string, number>();
  for (const h of invested) sectorWeights.set(h.sector, (sectorWeights.get(h.sector) ?? 0) + h.marketValueCents);
  const investedTotal = summary.holdingsValueCents || 1;
  const [topSector, topSectorValue] = [...sectorWeights.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  if (topSector && invested.length > 1 && topSectorValue / investedTotal > 0.6) {
    cards.push({ tone: "warn", title: `${((topSectorValue / investedTotal) * 100).toFixed(0)}% of your stocks are in ${topSector}`, detail: "Positions in one sector tend to move together, so this is less diversified than the number of holdings suggests." });
  }
  if (invested.length >= 2) {
    const d = diversificationScore(invested.map((h) => h.marketValueCents));
    cards.push(d.score >= 70
      ? { tone: "good", title: `Well diversified (score ${d.score}/100)`, detail: `Your portfolio behaves like about ${d.effectiveHoldings} equally sized positions.` }
      : { tone: "warn", title: `Diversification score ${d.score}/100`, detail: `Your ${invested.length} positions behave like only ${d.effectiveHoldings} equal ones because a few dominate. Spreading size more evenly lowers single-name risk.` });
  }
  const markets = new Set(invested.map((h) => h.market));
  if (invested.length >= 4 && markets.size === 1) cards.push({ tone: "warn", title: `Everything is in ${[...markets][0]}`, detail: "Adding another region (for example India, Europe or Japan) or an asset like gold reduces exposure to one economy and one currency." });

  // Over-trading: trades per active week over the last 30 days.
  const last30 = recent.filter((t) => t.createdAt.getTime() > Date.now() - 30 * 86_400_000);
  if (last30.length >= 40) cards.push({ tone: "risk", title: `${last30.length} trades in 30 days`, detail: "Very frequent trading usually lowers returns once real-world costs and taxes apply, and often reflects reacting to noise. Try writing down why before each trade." });

  // Disposition effect: winners sold fast, losers held long.
  const sells = recent.filter((t) => t.side === "sell");
  const wins = sells.filter((t) => t.realizedPnlCents > 0);
  const losses = sells.filter((t) => t.realizedPnlCents < 0);
  if (sells.length >= 4) {
    const winRate = (wins.length / sells.length) * 100;
    const avgWin = wins.length ? wins.reduce((a, t) => a + t.realizedPnlCents, 0) / wins.length : 0;
    const avgLoss = losses.length ? -losses.reduce((a, t) => a + t.realizedPnlCents, 0) / losses.length : 0;
    if (avgLoss > 0 && avgWin < avgLoss * 0.7) {
      cards.push({ tone: "risk", title: "Small wins, bigger losses", detail: `Your average winning sale is ${(avgWin / avgLoss).toFixed(2)}x your average loss, with a ${winRate.toFixed(0)}% win rate. That pattern (cutting winners early, letting losers run) is the disposition effect. Stop-losses and take-profit targets set in advance help.` });
    } else if (wins.length && avgWin >= avgLoss) {
      cards.push({ tone: "good", title: "Letting winners pay for losers", detail: `Your average win is at least as large as your average loss, with a ${winRate.toFixed(0)}% win rate. Keep sizing consistently.` });
    }
  }
  const longLosers = invested.filter((h) => h.unrealizedPct < -15 && (Date.now() - (openSince.get(h.symbol)?.getTime() ?? Date.now())) > 30 * 86_400_000);
  if (longLosers.length) cards.push({ tone: "warn", title: `Holding ${longLosers.length} losing position${longLosers.length > 1 ? "s" : ""} for over a month`, detail: `${longLosers.map((h) => `${h.symbol} (${h.unrealizedPct.toFixed(0)}%)`).join(", ")}. Ask whether you'd buy it today at this price; if not, the original reason may no longer hold.` });

  if (risk) {
    if (risk.maxDrawdownPct < -20) cards.push({ tone: "risk", title: `Max drawdown ${risk.maxDrawdownPct.toFixed(1)}%`, detail: "Your account has fallen more than 20% from a peak. Smaller position sizes and stop-losses limit how deep these holes get." });
    if (risk.beta != null && risk.beta > 1.4) cards.push({ tone: "warn", title: `High market sensitivity (beta ${risk.beta.toFixed(2)})`, detail: "Your portfolio tends to move about 1.4x or more as much as the S&P 500, which amplifies both rallies and sell-offs." });
    if (risk.sharpe != null && risk.sharpe > 1 && risk.days > 20) cards.push({ tone: "good", title: `Strong risk-adjusted return (Sharpe ${risk.sharpe.toFixed(2)})`, detail: "You're being paid well for the volatility you take. Check that a few lucky trades aren't driving it." });
  }

  if (!cards.some((c) => c.tone !== "good")) cards.push({ tone: "good", title: "No red flags", detail: "Nothing stands out right now. Keep reviewing your trades weekly." });
  return cards;
}

export async function loadCoachInputs(db: Db, userId: string) {
  const since = new Date(Date.now() - 180 * 86_400_000);
  const recent = await db
    .select({ symbol: trades.symbol, side: trades.side, quantity: trades.quantity, price: trades.price, realizedPnlCents: trades.realizedPnlCents, createdAt: trades.createdAt })
    .from(trades)
    .where(and(eq(trades.userId, userId), gte(trades.createdAt, since)))
    .orderBy(desc(trades.createdAt))
    .limit(1000);
  const pos = await db.select({ symbol: positions.symbol, openedAt: positions.openedAt }).from(positions).where(eq(positions.userId, userId));
  return { recent, openSince: new Map(pos.map((p) => [p.symbol, p.openedAt])) };
}
