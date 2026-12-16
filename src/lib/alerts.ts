import type { Db } from "@/db";
import { newId, nowIso, putItem, queryAll, row, scanAll, updateItem } from "@/db/dynamo";
import type { AlertRow } from "@/db/rows";
import { SymbolError, getQuote, normalizeSymbol } from "./market";
import type { Quote } from "./market/types";
import { LIMITS } from "./limits";

export class AlertError extends Error {}

export async function createAlert(db: Db, input: { userId: string; symbol: string; price: number; note?: string }) {
  const symbol = normalizeSymbol(input.symbol);
  if (!symbol) throw new AlertError("Enter a valid symbol.");
  if (!Number.isFinite(input.price) || input.price <= 0) throw new AlertError("Enter a valid price.");
  const n = (await listAlerts(db, input.userId)).filter((a) => a.status === "active").length;
  if (n >= LIMITS.maxActiveAlerts) throw new AlertError(`You can have up to ${LIMITS.maxActiveAlerts} active alerts.`);
  // The condition follows from where the target sits relative to the current price.
  const quote = await getQuote(symbol).catch((e) => {
    if (e instanceof SymbolError) throw new AlertError(e.message);
    throw e;
  });
  const condition = input.price >= quote.price ? "above" : "below";
  const alert: AlertRow = {
    id: newId(),
    userId: input.userId,
    symbol,
    condition,
    price: input.price,
    note: input.note?.slice(0, 140) || null,
    status: "active",
    triggeredPrice: null,
    triggeredAt: null,
    seen: false,
    createdAt: new Date(),
  };
  await putAlert(db, alert);
  return alert;
}

/** Stores an alert; `activeSymbol` puts it in the active-alerts index until it fires or is cancelled. */
export async function putAlert(db: Db, a: AlertRow): Promise<void> {
  await putItem(db, "alerts", {
    ...a,
    createdAt: a.createdAt.toISOString(),
    triggeredAt: a.triggeredAt ? a.triggeredAt.toISOString() : null,
    ...(a.status === "active" ? { activeSymbol: a.symbol } : {}),
  });
}

export async function cancelAlert(db: Db, userId: string, id: string) {
  await updateItem(db, "alerts", { userId, id }, {
    set: { status: "cancelled" },
    remove: ["activeSymbol"],
    condition: "#st = :active",
    names: { "#st": "status" },
    values: { ":active": "active" },
  });
}

/** Symbols that have at least one active alert (reads the sparse active-alerts index). */
export async function activeAlertSymbols(db: Db): Promise<string[]> {
  const items = await scanAll<{ activeSymbol: string }>(db, "alerts", { IndexName: "active-by-symbol", ProjectionExpression: "activeSymbol", max: 20_000 });
  return [...new Set(items.map((i) => i.activeSymbol))];
}

/**
 * Fires every active alert whose target the quotes have reached. `onFired` runs once per alert that
 * this call fired (not for one a racing check fired first), for example to send an email.
 */
export async function evaluateAlerts(db: Db, quotes: Map<string, Quote>, onFired?: (alert: AlertRow, price: number) => Promise<void>): Promise<number> {
  const symbols = [...quotes.keys()];
  if (!symbols.length) return 0;
  const active = (
    await Promise.all(
      symbols.map((s) => queryAll(db, "alerts", "#as = :s", { IndexName: "active-by-symbol", ExpressionAttributeNames: { "#as": "activeSymbol" }, values: { ":s": s }, max: 1000 })),
    )
  )
    .flat()
    .map((i) => row<AlertRow>(i));
  let n = 0;
  for (const a of active) {
    const q = quotes.get(a.symbol);
    if (!q) continue;
    const hit = a.condition === "above" ? q.price >= a.price : q.price <= a.price;
    if (!hit) continue;
    // Conditional on still being active, so an alert fires once even if two checks race.
    const fired = await updateItem(db, "alerts", { userId: a.userId, id: a.id }, {
      set: { status: "triggered", triggeredPrice: q.price, triggeredAt: nowIso(), seen: false },
      remove: ["activeSymbol"],
      condition: "#st = :active",
      names: { "#st": "status" },
      values: { ":active": "active" },
    });
    if (fired) {
      n++;
      if (onFired) await onFired(a, q.price).catch((e) => console.error("alert follow-up failed", e));
    }
  }
  return n;
}

export async function listAlerts(db: Db, userId: string): Promise<AlertRow[]> {
  const items = await queryAll(db, "alerts", "#u = :u", { ExpressionAttributeNames: { "#u": "userId" }, values: { ":u": userId }, ConsistentRead: true });
  return items
    .map((i) => row<AlertRow>(i))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 300);
}

async function unseen(db: Db, userId: string): Promise<AlertRow[]> {
  return (await listAlerts(db, userId)).filter((a) => a.status === "triggered" && !a.seen);
}

export async function unseenAlertCount(db: Db, userId: string): Promise<number> {
  return (await unseen(db, userId)).length;
}

export async function markAlertsSeen(db: Db, userId: string) {
  for (const a of await unseen(db, userId)) {
    await updateItem(db, "alerts", { userId, id: a.id }, { set: { seen: true } });
  }
}
