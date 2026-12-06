import { and, count, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { orders, positions } from "@/db/schema";
import { SymbolError, getCandles, getQuote, getQuotes, normalizeSymbol } from "./market";
import { allowsFractional, isTradable } from "./market/catalog";
import type { Quote } from "./market/types";
import { executeTrade, roundQty, TradeError, validateQuantity } from "./trading";
import { logActivity } from "./activity";
import { LIMITS } from "./limits";

export class OrderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrderError";
  }
}

export type OrderRow = typeof orders.$inferSelect;
type QuoteFn = (symbol: string) => Promise<Quote>;

export type PlaceOrderInput = {
  userId: string;
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit" | "stop";
  quantity: number;
  /** Ignored for queued market orders (the last price is stored for reference). */
  triggerPrice: number;
  ocoGroup?: string;
};

/** Whether the order's condition is met at this price. */
export function shouldTrigger(o: Pick<OrderRow, "side" | "type" | "triggerPrice">, price: number): boolean {
  if (o.type === "market") return true;
  if (o.type === "limit") return o.side === "buy" ? price <= o.triggerPrice : price >= o.triggerPrice;
  return o.side === "buy" ? price >= o.triggerPrice : price <= o.triggerPrice;
}

async function quoteOrOrderError(quoteFn: QuoteFn, symbol: string) {
  try {
    return await quoteFn(symbol);
  } catch (e) {
    if (e instanceof SymbolError) throw new OrderError(e.message);
    throw e;
  }
}

export async function placeOrder(db: Db, input: PlaceOrderInput, quoteFn: QuoteFn = getQuote): Promise<OrderRow> {
  const symbol = normalizeSymbol(input.symbol);
  if (!symbol) throw new OrderError("Enter a valid symbol.");
  const quote = await quoteOrOrderError(quoteFn, symbol);
  if (input.type === "market") input = { ...input, triggerPrice: quote.price };
  if (!Number.isFinite(input.triggerPrice) || input.triggerPrice <= 0) throw new OrderError("Enter a valid trigger price.");
  if (!isTradable(quote.type)) throw new OrderError("Indices cannot be traded directly.");
  const qtyError = validateQuantity(input.quantity, allowsFractional(quote.type));
  if (qtyError) throw new OrderError(qtyError);
  const qty = roundQty(input.quantity);

  const [{ n }] = await db.select({ n: count() }).from(orders).where(and(eq(orders.userId, input.userId), eq(orders.status, "open")));
  if (n >= LIMITS.maxOpenOrders) throw new OrderError(`You can have up to ${LIMITS.maxOpenOrders} open orders.`);
  if (input.side === "sell") {
    const [pos] = await db.select().from(positions).where(and(eq(positions.userId, input.userId), eq(positions.symbol, symbol))).limit(1);
    if (!pos || pos.quantity + 1e-9 < qty) throw new OrderError(`You hold ${pos?.quantity ?? 0} of ${symbol}. Short selling is not supported.`);
  }

  const [row] = await db
    .insert(orders)
    .values({ userId: input.userId, symbol, side: input.side, type: input.type, quantity: qty, triggerPrice: input.triggerPrice, currency: quote.currency, ocoGroup: input.ocoGroup ?? null })
    .returning();
  await logActivity(db, { userId: input.userId, action: "order.placed", detail: { id: row.id, symbol, side: input.side, type: input.type, quantity: qty, triggerPrice: input.triggerPrice } });

  // A marketable order fills immediately, like a real exchange, but only during the session.
  if (quote.marketState === "open" && shouldTrigger(row, quote.price)) await fillOrder(db, row, quote.price, quoteFn);
  const [fresh] = await db.select().from(orders).where(eq(orders.id, row.id)).limit(1);
  return fresh;
}

/** Stop-loss and take-profit for a holding, linked so filling one cancels the other. */
export async function placeBracket(db: Db, input: { userId: string; symbol: string; quantity: number; stopLoss?: number; takeProfit?: number }, quoteFn: QuoteFn = getQuote) {
  if (!input.stopLoss && !input.takeProfit) throw new OrderError("Set a stop-loss, a take-profit, or both.");
  const quote = await quoteOrOrderError(quoteFn, normalizeSymbol(input.symbol) ?? input.symbol);
  if (input.stopLoss && input.stopLoss >= quote.price) throw new OrderError("Stop-loss must be below the current price.");
  if (input.takeProfit && input.takeProfit <= quote.price) throw new OrderError("Take-profit must be above the current price.");
  const ocoGroup = input.stopLoss && input.takeProfit ? crypto.randomUUID() : undefined;
  const placed: OrderRow[] = [];
  if (input.stopLoss) placed.push(await placeOrder(db, { userId: input.userId, symbol: input.symbol, side: "sell", type: "stop", quantity: input.quantity, triggerPrice: input.stopLoss, ocoGroup }, quoteFn));
  if (input.takeProfit) placed.push(await placeOrder(db, { userId: input.userId, symbol: input.symbol, side: "sell", type: "limit", quantity: input.quantity, triggerPrice: input.takeProfit, ocoGroup }, quoteFn));
  return placed;
}

export async function cancelOrder(db: Db, userId: string, orderId: string): Promise<boolean> {
  const rows = await db
    .update(orders)
    .set({ status: "cancelled", closedAt: new Date(), reason: "Cancelled by you" })
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId), eq(orders.status, "open")))
    .returning({ id: orders.id });
  if (rows.length) await logActivity(db, { userId, action: "order.cancelled", detail: { id: orderId } });
  return rows.length > 0;
}

/**
 * Fills one order at `fillPrice`. The order is first claimed (open -> filling) with a conditional
 * update, so two concurrent matchers can never fill the same order twice.
 */
export async function fillOrder(db: Db, order: OrderRow, fillPrice: number, quoteFn: QuoteFn = getQuote): Promise<"filled" | "rejected" | "skipped"> {
  const claimed = await db
    .update(orders)
    .set({ status: "filling" })
    .where(and(eq(orders.id, order.id), eq(orders.status, "open")))
    .returning({ id: orders.id });
  if (!claimed.length) return "skipped";
  try {
    const result = await executeTrade(
      db,
      { userId: order.userId, symbol: order.symbol, side: order.side, quantity: order.quantity, orderType: order.type, allowClosedMarket: true },
      async (s) => ({ ...(await quoteFn(s)), price: fillPrice }),
    );
    await db.update(orders).set({ status: "filled", tradeId: result.id, closedAt: new Date() }).where(eq(orders.id, order.id));
    if (order.ocoGroup) {
      await db
        .update(orders)
        .set({ status: "cancelled", closedAt: new Date(), reason: "Other side of the bracket filled" })
        .where(and(eq(orders.ocoGroup, order.ocoGroup), eq(orders.status, "open")));
    }
    return "filled";
  } catch (e) {
    if (e instanceof TradeError) {
      await db.update(orders).set({ status: "rejected", reason: e.message, closedAt: new Date() }).where(eq(orders.id, order.id));
      return "rejected";
    }
    await db.update(orders).set({ status: "open" }).where(eq(orders.id, order.id));
    throw e;
  }
}

/** Checks open orders for these symbols against fresh quotes. */
export async function matchOrders(db: Db, quotes: Map<string, Quote>): Promise<number> {
  const symbols = [...quotes.keys()];
  if (!symbols.length) return 0;
  const open = await db.select().from(orders).where(and(eq(orders.status, "open"), inArray(orders.symbol, symbols))).limit(500);
  let filled = 0;
  for (const o of open) {
    const q = quotes.get(o.symbol);
    // Orders only trigger on prices from an open session, never on a stale closing price.
    if (q && q.marketState === "open" && shouldTrigger(o, q.price) && (await fillOrder(db, o, q.price)) === "filled") filled++;
  }
  return filled;
}

export async function matchOrdersForUser(db: Db, userId: string): Promise<void> {
  const open = await db.selectDistinct({ symbol: orders.symbol }).from(orders).where(and(eq(orders.userId, userId), eq(orders.status, "open")));
  if (open.length) await matchOrders(db, await getQuotes(open.map((o) => o.symbol)));
}

/**
 * Daily safety net: checks each open order against every daily bar that opened after it was
 * placed, so a crossing that happened while nobody was online still fills at the trigger price
 * (or at the open when the price gapped through it). Queued market orders fill at that open.
 */
export async function sweepOpenOrders(db: Db): Promise<number> {
  const open = await db.select().from(orders).where(eq(orders.status, "open")).limit(1000);
  let filled = 0;
  for (const o of open) {
    let candles: Awaited<ReturnType<typeof getCandles>>["candles"];
    try {
      ({ candles } = await getCandles(o.symbol, "1D"));
    } catch (e) {
      if (e instanceof SymbolError) continue; // no verifiable prices right now: leave the order for the next sweep
      throw e;
    }
    const placed = o.createdAt.getTime() / 1000;
    for (const c of candles) {
      if (c.time <= placed) continue;
      const crossed =
        o.type === "market" ? true : o.type === "limit" ? (o.side === "buy" ? c.low <= o.triggerPrice : c.high >= o.triggerPrice) : o.side === "buy" ? c.high >= o.triggerPrice : c.low <= o.triggerPrice;
      if (!crossed) continue;
      const gapped = shouldTrigger(o, c.open);
      const price = o.type === "market" || gapped ? c.open : o.triggerPrice;
      if ((await fillOrder(db, o, price)) === "filled") filled++;
      break;
    }
  }
  return filled;
}

export async function listOrders(db: Db, userId: string, status: "open" | "closed", limit = 200) {
  const rows = await db.select().from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.createdAt)).limit(limit);
  return rows.filter((r) => (status === "open" ? r.status === "open" || r.status === "filling" : r.status !== "open" && r.status !== "filling"));
}
