import type { Db } from "@/db";
import { batchGet, countQuery, countScan, deleteItem, getItem, newId, nowIso, putItem, queryAll, row, scanAll } from "@/db/dynamo";
import type { ActivityRow, IndicatorRow, PositionRow, ScenarioResultRow, TradeRow, UserItem, UserRow, WatchRow } from "@/db/rows";

/** Read helpers for pages, exports and tests. Writes with business rules live in their own modules. */

const byUser = (userId: string) => ({ ExpressionAttributeNames: { "#u": "userId" }, values: { ":u": userId } });
const newestFirst = <T extends { createdAt: Date }>(rows: T[]) => rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

export async function listPositions(db: Db, userId: string): Promise<PositionRow[]> {
  return (await queryAll(db, "positions", "#u = :u", { ...byUser(userId), ConsistentRead: true })).map((i) => row<PositionRow>(i));
}

export async function getPosition(db: Db, userId: string, symbol: string): Promise<PositionRow | null> {
  const item = await getItem(db, "positions", { userId, symbol }, true);
  return item ? row<PositionRow>(item) : null;
}

/** A user's trades, newest first (or oldest first with `ascending`). */
export async function listTrades(db: Db, userId: string, opts: { limit?: number; symbol?: string; orderType?: TradeRow["orderType"]; since?: Date; ascending?: boolean } = {}): Promise<TradeRow[]> {
  const filters: string[] = [];
  const names: Record<string, string> = { "#u": "userId" };
  const values: Record<string, unknown> = { ":u": userId };
  if (opts.symbol) {
    filters.push("#sym = :sym");
    names["#sym"] = "symbol";
    values[":sym"] = opts.symbol;
  }
  if (opts.orderType) {
    filters.push("#ot = :ot");
    names["#ot"] = "orderType";
    values[":ot"] = opts.orderType;
  }
  let key = "#u = :u";
  if (opts.since) {
    key += " AND #sk >= :since";
    names["#sk"] = "sk";
    values[":since"] = opts.since.toISOString();
  }
  const items = await queryAll(db, "trades", key, {
    ExpressionAttributeNames: names,
    values,
    ...(filters.length ? { FilterExpression: filters.join(" AND ") } : {}),
    ScanIndexForward: !!opts.ascending,
    ConsistentRead: true,
    max: opts.limit,
  });
  return items.map((i) => row<TradeRow>(i));
}

export async function listWatchlist(db: Db, userId: string, limit?: number): Promise<WatchRow[]> {
  const rows = (await queryAll(db, "watchlist", "#u = :u", { ...byUser(userId), ConsistentRead: true })).map((i) => row<WatchRow>(i));
  return newestFirst(rows).slice(0, limit ?? rows.length);
}

export async function isWatched(db: Db, userId: string, symbol: string): Promise<boolean> {
  return !!(await getItem(db, "watchlist", { userId, symbol }, true));
}

export async function addWatch(db: Db, userId: string, symbol: string): Promise<void> {
  await putItem(db, "watchlist", { userId, symbol, createdAt: nowIso() });
}

export async function removeWatch(db: Db, userId: string, symbol: string): Promise<void> {
  await deleteItem(db, "watchlist", { userId, symbol });
}

export async function countWatchlist(db: Db, userId: string): Promise<number> {
  return countQuery(db, "watchlist", "#u = :u", byUser(userId));
}

export async function listIndicators(db: Db, userId: string): Promise<IndicatorRow[]> {
  return newestFirst((await queryAll(db, "indicators", "#u = :u", { ...byUser(userId), ConsistentRead: true })).map((i) => row<IndicatorRow>(i)));
}

export async function addIndicator(db: Db, userId: string, input: Pick<IndicatorRow, "name" | "formula" | "placement" | "color">): Promise<void> {
  await putItem(db, "indicators", { userId, id: newId(), ...input, createdAt: nowIso() });
}

export async function removeIndicator(db: Db, userId: string, id: string): Promise<void> {
  await deleteItem(db, "indicators", { userId, id });
}

export async function addScenarioResult(db: Db, input: Omit<ScenarioResultRow, "id" | "createdAt">): Promise<void> {
  await putItem(db, "scenarios", { ...input, id: newId(), createdAt: nowIso() });
}

/** Best run per player for one scenario, highest return first, with display names. */
export async function scenarioLeaderboard(db: Db, scenario: string, limit = 100) {
  const items = await queryAll(db, "scenarios", "#s = :s", {
    IndexName: "by-scenario",
    ExpressionAttributeNames: { "#s": "scenario" },
    values: { ":s": scenario },
    ScanIndexForward: false,
    max: limit,
  });
  const rows = items.map((i) => row<ScenarioResultRow>(i));
  const users = await batchGet<UserItem>(db, "users", [...new Set(rows.map((r) => r.userId))].map((id) => ({ id })));
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  return rows.filter((r) => nameOf.has(r.userId)).map((r) => ({ ...r, name: nameOf.get(r.userId) as string }));
}

/** Per scenario: the user's best return, and everyone's best return and player count. */
export async function scenarioSummaries(db: Db, userId: string) {
  const all = (await scanAll(db, "scenarios")).map((i) => row<ScenarioResultRow>(i));
  const mine = new Map<string, number>();
  const best = new Map<string, { best: number; players: Set<string> }>();
  for (const r of all) {
    if (r.userId === userId) mine.set(r.scenario, Math.max(mine.get(r.scenario) ?? -Infinity, r.returnPct));
    const b = best.get(r.scenario) ?? { best: -Infinity, players: new Set<string>() };
    b.best = Math.max(b.best, r.returnPct);
    b.players.add(r.userId);
    best.set(r.scenario, b);
  }
  return {
    mine: [...mine.entries()].map(([scenario, best]) => ({ scenario, best })),
    all: [...best.entries()].map(([scenario, b]) => ({ scenario, best: b.best, players: b.players.size })),
  };
}

export async function listUsers(db: Db): Promise<(Omit<UserRow, "cashCents" | "currency"> & { cashCents: number | null; currency: string | null })[]> {
  const items = await scanAll<UserItem>(db, "users");
  return items.map((i) => ({ ...row<UserRow>(i), cashCents: i.cashCents ?? null, currency: i.currency ?? null }));
}

export async function recentActivity(db: Db, limit = 15): Promise<ActivityRow[]> {
  const items = await queryAll(db, "activity", "#f = :f", { IndexName: "feed", ExpressionAttributeNames: { "#f": "feed" }, values: { ":f": "all" }, ScanIndexForward: false, max: limit });
  return items.map((i) => row<ActivityRow>(i));
}

/** Platform counts for the admin console (table scans; fine at this scale). */
export async function adminCounts(db: Db, since: Date) {
  const sinceIso = since.toISOString();
  const [tradesAll, tradesDay, openOrders] = await Promise.all([
    countScan(db, "trades"),
    countScan(db, "trades", { FilterExpression: "#c >= :since", ExpressionAttributeNames: { "#c": "createdAt" }, ExpressionAttributeValues: { ":since": sinceIso } }),
    countScan(db, "orders", { IndexName: "open-by-symbol" }),
  ]);
  return { tradesAll, tradesDay, openOrders };
}
