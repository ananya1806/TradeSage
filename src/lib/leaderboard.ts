import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { accounts, positions, trades, users } from "@/db/schema";
import { getQuotes } from "./market";
import { getFxRate } from "./market/fx";
import { getNetDepositsCents } from "./wallet";
import { getPortfolioSeries } from "./portfolio";
import { dailyReturns, riskMetrics } from "./risk";
import { sql } from "drizzle-orm";

export type LeaderRow = { userId: string; name: string; returnPct: number; trades: number; positions: number; sharpe: number | null; maxDrawdownPct: number | null; weekReturnPct: number | null };

let cache: { at: number; rows: LeaderRow[] } | null = null;
const TTL = 5 * 60_000;

/** Ranks traders by total return on what they were given, refreshed every five minutes. */
export async function getLeaderboard(db: Db): Promise<LeaderRow[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.rows;
  const people = await db
    .select({ id: users.id, name: users.name, cash: accounts.cashCents, currency: accounts.currency })
    .from(users)
    .innerJoin(accounts, eq(accounts.userId, users.id))
    .where(eq(users.disabled, false))
    .limit(500);
  const pos = await db.select().from(positions);
  const quotes = await getQuotes([...new Set(pos.map((p) => p.symbol))]);
  const tradeCounts = await db.select({ userId: trades.userId, n: sql<number>`count(*)::int` }).from(trades).groupBy(trades.userId);
  const countOf = new Map(tradeCounts.map((t) => [t.userId, t.n]));

  const rows: LeaderRow[] = [];
  for (const p of people) {
    let holdings = 0;
    const mine = pos.filter((x) => x.userId === p.id);
    for (const h of mine) {
      const q = quotes.get(h.symbol);
      if (!q) continue;
      holdings += q.price * h.quantity * (await getFxRate(q.currency, p.currency)).rate * 100;
    }
    const deposits = await getNetDepositsCents(db, p.id);
    if (deposits <= 0) continue;
    const parts = p.name.trim().split(/\s+/);
    rows.push({
      userId: p.id,
      name: parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0],
      returnPct: ((p.cash + holdings - deposits) / deposits) * 100,
      trades: countOf.get(p.id) ?? 0,
      positions: mine.length,
      sharpe: null,
      maxDrawdownPct: null,
      weekReturnPct: null,
    });
  }
  rows.sort((a, b) => b.returnPct - a.returnPct);
  // Risk metrics for active traders (bounded, so the 5-minute refresh stays cheap).
  for (const r of rows.filter((x) => x.trades > 0).slice(0, 60)) {
    const series = await getPortfolioSeries(db, r.userId, 180);
    // Time-weighted return over the last 7 days, with deposits and refills left out.
    const week = dailyReturns(series.filter((p) => p.time >= Date.now() / 1000 - 8 * 86_400));
    if (week.length) r.weekReturnPct = (week.reduce((a, x) => a * (1 + x.r), 1) - 1) * 100;
    const m = riskMetrics(series);
    if (m) {
      r.sharpe = m.days >= 10 ? m.sharpe : null;
      r.maxDrawdownPct = m.maxDrawdownPct;
    }
  }
  cache = { at: Date.now(), rows };
  return rows;
}
