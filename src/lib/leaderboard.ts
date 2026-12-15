import type { Db } from "@/db";
import { scanAll } from "@/db/dynamo";
import type { UserItem } from "@/db/rows";
import { getQuotes } from "./market";
import { getFxRate } from "./market/fx";
import { getNetDepositsCents } from "./wallet";
import { getPortfolioSeries } from "./portfolio";
import { dailyReturns, riskMetrics } from "./risk";

export type LeaderRow = { userId: string; name: string; returnPct: number; trades: number; positions: number; sharpe: number | null; maxDrawdownPct: number | null; weekReturnPct: number | null };

let cache: { at: number; rows: LeaderRow[] } | null = null;
const TTL = 5 * 60_000;

/** Ranks traders by total return on what they were given, refreshed every five minutes. */
export async function getLeaderboard(db: Db): Promise<LeaderRow[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.rows;
  // Scans: the leaderboard needs everyone, and it is cached for five minutes.
  const people = (await scanAll<UserItem>(db, "users"))
    .filter((u) => !u.disabled && u.cashCents !== undefined)
    .slice(0, 500)
    .map((u) => ({ id: u.id, name: u.name, cash: u.cashCents as number, currency: u.currency ?? "USD", trades: u.tradeCount ?? 0 }));
  const pos = await scanAll<{ userId: string; symbol: string; quantity: number }>(db, "positions");
  const quotes = await getQuotes([...new Set(pos.map((p) => p.symbol))]);
  const countOf = new Map(people.map((p) => [p.id, p.trades]));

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
