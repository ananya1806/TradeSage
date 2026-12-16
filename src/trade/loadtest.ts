import type { Db } from "@/db";
import { getLedger, getAccount } from "@/lib/wallet";
import { listPositions, listTrades } from "@/lib/store";

/** Pieces of the load test that are plain logic, kept here so they can be tested. */

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i];
}

export function summarize(latenciesMs: number[], elapsedMs: number) {
  const s = [...latenciesMs].sort((a, b) => a - b);
  return {
    requests: s.length,
    p50: percentile(s, 50),
    p95: percentile(s, 95),
    p99: percentile(s, 99),
    max: s.at(-1) ?? 0,
    perSecond: elapsedMs > 0 ? Math.round((s.length / elapsedMs) * 1000 * 10) / 10 : 0,
  };
}

export type UserCheck = {
  userId: string;
  cashCents: number;
  filledTrades: number;
  problems: string[];
};

/**
 * Checks one account against what it should look like after the test. Reads the data back from
 * the database (strongly consistent), not from what the API said.
 * `apiTradeIds` are the distinct trade ids the API reported as filled for this user.
 */
export async function reconcileUser(db: Db, userId: string, startCents: number, apiTradeIds: ReadonlySet<string>): Promise<UserCheck> {
  const problems: string[] = [];
  const { cashCents } = await getAccount(db, userId);
  if (cashCents < 0) problems.push(`overspent: cash is ${cashCents}`);

  const ledger = await getLedger(db, userId, 5000);
  const ledgerSum = ledger.reduce((t, l) => t + l.amountCents, 0);
  if (ledgerSum !== cashCents) problems.push(`ledger adds up to ${ledgerSum} but cash is ${cashCents}`);
  const spent = ledger.filter((l) => l.kind === "trade_buy").reduce((t, l) => t - l.amountCents, 0);
  if (spent > startCents) problems.push(`spent ${spent} on trades but started with ${startCents}`);

  const trades = await listTrades(db, userId, { limit: 5000 });
  const dbIds = new Set(trades.map((t) => t.id));
  if (dbIds.size !== trades.length) problems.push("duplicate trade ids");
  for (const id of apiTradeIds) if (!dbIds.has(id)) problems.push(`API reported trade ${id} that is not stored`);
  if (dbIds.size !== apiTradeIds.size) problems.push(`${dbIds.size} trades stored but the API reported ${apiTradeIds.size} filled`);
  if (ledger.filter((l) => l.kind === "trade_buy").length !== trades.length) problems.push("ledger buy entries and trades differ");

  const bought = trades.filter((t) => t.side === "buy").reduce((q, t) => q + t.quantity, 0);
  const held = (await listPositions(db, userId)).reduce((q, p) => q + p.quantity, 0);
  if (Math.abs(bought - held) > 1e-6) problems.push(`bought ${bought} but hold ${held}`);

  return { userId, cashCents, filledTrades: trades.length, problems };
}
