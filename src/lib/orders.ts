import type { Db } from "@/db";
import { getItem, newId, nowIso, putItem, queryAll, row, scanAll, updateItem } from "@/db/dynamo";
import type { OrderRow } from "@/db/rows";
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

export type { OrderRow };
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

  const open = await userOrders(db, input.userId, "open");
  if (open.length >= LIMITS.maxOpenOrders) throw new OrderError(`You can have up to ${LIMITS.maxOpenOrders} open orders.`);
  if (input.side === "sell") {
    const pos = await getItem<{ quantity: number }>(db, "positions", { userId: input.userId, symbol }, true);
    if (!pos || pos.quantity + 1e-9 < qty) throw new OrderError(`You hold ${pos?.quantity ?? 0} of ${symbol}. Short selling is not supported.`);
  }

  const created: OrderRow = {
    id: newId(),
    userId: input.userId,
    symbol,
    side: input.side,
    type: input.type,
    quantity: qty,
    triggerPrice: input.triggerPrice,
    currency: quote.currency,
    status: "open",
    ocoGroup: input.ocoGroup ?? null,
    tradeId: null,
    reason: null,
    createdAt: new Date(),
    closedAt: null,
  };
  // `openSymbol` puts the order in the open-orders index until it fills or is cancelled.
  await putItem(db, "orders", { ...created, createdAt: created.createdAt.toISOString(), openSymbol: symbol });
  await logActivity(db, { userId: input.userId, action: "order.placed", detail: { id: created.id, symbol, side: input.side, type: input.type, quantity: qty, triggerPrice: input.triggerPrice } });

  // A marketable order fills immediately, like a real exchange, but only during the session.
  if (quote.marketState === "open" && shouldTrigger(created, quote.price)) await fillOrder(db, created, quote.price, quoteFn);
  return (await getOrder(db, input.userId, created.id)) ?? created;
}

export async function getOrder(db: Db, userId: string, id: string): Promise<OrderRow | null> {
  const item = await getItem(db, "orders", { userId, id }, true);
  return item ? row<OrderRow>(item) : null;
}

/** A user's orders, newest first; optionally only those in one status. */
export async function userOrders(db: Db, userId: string, status?: OrderRow["status"]): Promise<OrderRow[]> {
  const items = await queryAll(db, "orders", "#u = :u", {
    ...(status ? { FilterExpression: "#s = :s" } : {}),
    ExpressionAttributeNames: { "#u": "userId", ...(status ? { "#s": "status" } : {}) },
    values: { ":u": userId, ...(status ? { ":s": status } : {}) },
    ConsistentRead: true,
  });
  return items.map((i) => row<OrderRow>(i)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** Open orders from the sparse open-orders index (optionally for one symbol). */
async function openOrders(db: Db, symbol?: string, max = 1000): Promise<OrderRow[]> {
  const items = symbol
    ? await queryAll(db, "orders", "#os = :s", { IndexName: "open-by-symbol", ExpressionAttributeNames: { "#os": "openSymbol" }, values: { ":s": symbol }, max })
    : await scanAll(db, "orders", { IndexName: "open-by-symbol", max });
  return items.map((i) => row<OrderRow>(i)).filter((o) => o.status === "open");
}

function setStatus(db: Db, order: Pick<OrderRow, "userId" | "id">, set: Record<string, unknown>, opts: { from?: OrderRow["status"]; reopen?: string } = {}) {
  return updateItem(db, "orders", { userId: order.userId, id: order.id }, {
    set: opts.reopen ? { ...set, openSymbol: opts.reopen } : set,
    remove: opts.reopen ? [] : ["openSymbol"],
    ...(opts.from ? { condition: "#st = :from", names: { "#st": "status" }, values: { ":from": opts.from } } : {}),
  });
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
  // The key includes the user id, so nobody can cancel someone else's order.
  if (!(await getItem(db, "orders", { userId, id: orderId }, true))) return false;
  const done = await setStatus(db, { userId, id: orderId }, { status: "cancelled", closedAt: nowIso(), reason: "Cancelled by you" }, { from: "open" });
  if (done) await logActivity(db, { userId, action: "order.cancelled", detail: { id: orderId } });
  return done;
}

/**
 * Fills one order at `fillPrice`. The order is first claimed (open -> filling) with a conditional
 * update, so two concurrent matchers can never fill the same order twice.
 */
export async function fillOrder(db: Db, order: OrderRow, fillPrice: number, quoteFn: QuoteFn = getQuote): Promise<"filled" | "rejected" | "skipped"> {
  const claimed = await setStatus(db, order, { status: "filling" }, { from: "open" });
  if (!claimed) return "skipped";
  try {
    const result = await executeTrade(
      db,
      { userId: order.userId, symbol: order.symbol, side: order.side, quantity: order.quantity, orderType: order.type, allowClosedMarket: true },
      async (s) => ({ ...(await quoteFn(s)), price: fillPrice }),
    );
    await setStatus(db, order, { status: "filled", tradeId: result.id, closedAt: nowIso() });
    if (order.ocoGroup) {
      const siblings = (await userOrders(db, order.userId, "open")).filter((o) => o.ocoGroup === order.ocoGroup && o.id !== order.id);
      for (const o of siblings) await setStatus(db, o, { status: "cancelled", closedAt: nowIso(), reason: "Other side of the bracket filled" }, { from: "open" });
    }
    return "filled";
  } catch (e) {
    if (e instanceof TradeError) {
      await setStatus(db, order, { status: "rejected", reason: e.message, closedAt: nowIso() });
      return "rejected";
    }
    await setStatus(db, order, { status: "open" }, { reopen: order.symbol });
    throw e;
  }
}

/** Checks open orders for these symbols against fresh quotes. */
export async function matchOrders(db: Db, quotes: Map<string, Quote>): Promise<number> {
  const symbols = [...quotes.keys()];
  if (!symbols.length) return 0;
  const open = (await Promise.all(symbols.map((s) => openOrders(db, s, 500)))).flat().slice(0, 500);
  let filled = 0;
  for (const o of open) {
    const q = quotes.get(o.symbol);
    // Orders only trigger on prices from an open session, never on a stale closing price.
    if (q && q.marketState === "open" && shouldTrigger(o, q.price) && (await fillOrder(db, o, q.price)) === "filled") filled++;
  }
  return filled;
}

export async function matchOrdersForUser(db: Db, userId: string): Promise<void> {
  const symbols = [...new Set((await userOrders(db, userId, "open")).map((o) => o.symbol))];
  if (symbols.length) await matchOrders(db, await getQuotes(symbols));
}

/**
 * Daily safety net: checks each open order against every daily bar that opened after it was
 * placed, so a crossing that happened while nobody was online still fills at the trigger price
 * (or at the open when the price gapped through it). Queued market orders fill at that open.
 */
export async function sweepOpenOrders(db: Db): Promise<number> {
  const open = await openOrders(db);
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
  const rows = (await userOrders(db, userId)).slice(0, limit);
  return rows.filter((r) => (status === "open" ? r.status === "open" || r.status === "filling" : r.status !== "open" && r.status !== "filling"));
}
