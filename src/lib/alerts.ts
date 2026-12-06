import { and, count, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { alerts } from "@/db/schema";
import { SymbolError, getQuote, normalizeSymbol } from "./market";
import type { Quote } from "./market/types";
import { LIMITS } from "./limits";

export class AlertError extends Error {}

export async function createAlert(db: Db, input: { userId: string; symbol: string; price: number; note?: string }) {
  const symbol = normalizeSymbol(input.symbol);
  if (!symbol) throw new AlertError("Enter a valid symbol.");
  if (!Number.isFinite(input.price) || input.price <= 0) throw new AlertError("Enter a valid price.");
  const [{ n }] = await db.select({ n: count() }).from(alerts).where(and(eq(alerts.userId, input.userId), eq(alerts.status, "active")));
  if (n >= LIMITS.maxActiveAlerts) throw new AlertError(`You can have up to ${LIMITS.maxActiveAlerts} active alerts.`);
  // The condition follows from where the target sits relative to the current price.
  const quote = await getQuote(symbol).catch((e) => {
    if (e instanceof SymbolError) throw new AlertError(e.message);
    throw e;
  });
  const condition = input.price >= quote.price ? "above" : "below";
  const [row] = await db.insert(alerts).values({ userId: input.userId, symbol, condition, price: input.price, note: input.note?.slice(0, 140) || null }).returning();
  return row;
}

export async function cancelAlert(db: Db, userId: string, id: string) {
  await db.update(alerts).set({ status: "cancelled" }).where(and(eq(alerts.id, id), eq(alerts.userId, userId), eq(alerts.status, "active")));
}

export async function evaluateAlerts(db: Db, quotes: Map<string, Quote>): Promise<number> {
  const symbols = [...quotes.keys()];
  if (!symbols.length) return 0;
  const active = await db.select().from(alerts).where(and(eq(alerts.status, "active"), inArray(alerts.symbol, symbols))).limit(1000);
  let n = 0;
  for (const a of active) {
    const q = quotes.get(a.symbol);
    if (!q) continue;
    const hit = a.condition === "above" ? q.price >= a.price : q.price <= a.price;
    if (!hit) continue;
    await db
      .update(alerts)
      .set({ status: "triggered", triggeredPrice: q.price, triggeredAt: new Date(), seen: false })
      .where(and(eq(alerts.id, a.id), eq(alerts.status, "active")));
    n++;
  }
  return n;
}

export async function listAlerts(db: Db, userId: string) {
  return db.select().from(alerts).where(eq(alerts.userId, userId)).orderBy(desc(alerts.createdAt)).limit(300);
}

export async function unseenAlertCount(db: Db, userId: string): Promise<number> {
  const [{ n }] = await db.select({ n: count() }).from(alerts).where(and(eq(alerts.userId, userId), eq(alerts.status, "triggered"), eq(alerts.seen, false)));
  return n;
}

export async function markAlertsSeen(db: Db, userId: string) {
  await db.update(alerts).set({ seen: true }).where(and(eq(alerts.userId, userId), eq(alerts.status, "triggered"), eq(alerts.seen, false)));
}
