import { and, count, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { accounts, cashLedger, positions, trades, users } from "@/db/schema";
import { SymbolError, getQuote, normalizeSymbol } from "./market";
import { allowsFractional, isTradable } from "./market/catalog";
import { getFxRate, type FxFn } from "./market/fx";
import type { Quote } from "./market/types";
import { logActivity } from "./activity";
import { LIMITS } from "./limits";

export type TradeErrorCode =
  | "INVALID_SYMBOL"
  | "INVALID_QUANTITY"
  | "NOT_TRADABLE"
  | "UNKNOWN_SYMBOL"
  | "INSUFFICIENT_FUNDS"
  | "INSUFFICIENT_SHARES"
  | "POSITION_LIMIT"
  | "NO_ACCOUNT"
  | "STALE_ACCOUNT"
  | "MARKET_CLOSED";

export class TradeError extends Error {
  readonly code: TradeErrorCode;
  constructor(code: TradeErrorCode, message: string) {
    super(message);
    this.name = "TradeError";
    this.code = code;
  }
}

export type TradeInput = {
  userId: string;
  symbol: string;
  side: "buy" | "sell";
  quantity: number;
  orderType?: "market" | "limit" | "stop";
  /** Only the order matcher sets this (it fills queued orders at a known session price). */
  allowClosedMarket?: boolean;
};

export type TradeResult = {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  currency: string;
  fxRate: number;
  accountCurrency: string;
  totalCents: number;
  realizedPnlCents: number;
  cashAfterCents: number;
  priceSource: Quote["source"];
};

type QuoteFn = (symbol: string) => Promise<Quote>;

const QTY_SCALE = 1e8;
const EPS = 1e-9;
export const roundQty = (q: number) => Math.round(q * QTY_SCALE) / QTY_SCALE;

export function validateQuantity(quantity: number, fractional: boolean): string | null {
  if (!Number.isFinite(quantity) || quantity <= 0) return "Quantity must be greater than zero.";
  if (quantity > LIMITS.maxTradeQuantity) return `Quantity cannot exceed ${LIMITS.maxTradeQuantity.toLocaleString("en-US")}.`;
  if (!fractional && !Number.isInteger(quantity)) return "Shares trade in whole units.";
  if (fractional && Math.abs(roundQty(quantity) - quantity) > EPS) return "Use at most 8 decimal places.";
  return null;
}

/**
 * Executes a market order at the server-side price. The client sends only symbol, side and
 * quantity. The instrument price is converted into the account currency at the live FX rate.
 * All checks run inside one transaction that row-locks the account, so concurrent orders cannot
 * overspend cash or oversell a position.
 */
export async function executeTrade(db: Db, input: TradeInput, quoteFn: QuoteFn = getQuote, fxFn: FxFn = getFxRate): Promise<TradeResult> {
  const symbol = normalizeSymbol(input.symbol);
  if (!symbol) throw new TradeError("INVALID_SYMBOL", "Enter a valid symbol.");

  // Network calls happen before the transaction so a slow upstream never holds a lock.
  let quote: Awaited<ReturnType<QuoteFn>>;
  try {
    quote = await quoteFn(symbol);
  } catch (e) {
    // Only instruments the data source recognises can be traded.
    if (e instanceof SymbolError) throw new TradeError("UNKNOWN_SYMBOL", e.message);
    throw e;
  }
  if (!isTradable(quote.type)) throw new TradeError("NOT_TRADABLE", "Indices cannot be traded directly. Trade an ETF or future that tracks it.");
  // Like a real broker: no instant fills while the exchange is shut. Callers queue the order instead.
  if (quote.marketState !== "open" && !input.allowClosedMarket) {
    throw new TradeError("MARKET_CLOSED", "The market is closed. Your order can be queued to execute at the next open.");
  }
  const qtyError = validateQuantity(input.quantity, allowsFractional(quote.type));
  if (qtyError) throw new TradeError("INVALID_QUANTITY", qtyError);
  const qty = roundQty(input.quantity);

  const [acctInfo] = await db.select({ currency: accounts.currency }).from(accounts).where(eq(accounts.userId, input.userId)).limit(1);
  if (!acctInfo) throw new TradeError("NO_ACCOUNT", "Account not found.");
  const fx = await fxFn(quote.currency, acctInfo.currency);
  const price = quote.price;
  const totalCents = Math.round(price * qty * fx.rate * 100);
  if (totalCents <= 0) throw new TradeError("INVALID_QUANTITY", "Order value is too small.");

  return db.transaction(async (tx) => {
    const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.id, input.userId)).limit(1);
    if (!user) throw new TradeError("NO_ACCOUNT", "Account not found.");
    const [acct] = await tx.select().from(accounts).where(eq(accounts.userId, input.userId)).limit(1).for("update");
    if (!acct) throw new TradeError("NO_ACCOUNT", "Account not found.");
    if (acct.currency !== acctInfo.currency) throw new TradeError("STALE_ACCOUNT", "Your account currency just changed. Please retry.");

    const [pos] = await tx
      .select()
      .from(positions)
      .where(and(eq(positions.userId, input.userId), eq(positions.symbol, symbol)))
      .limit(1)
      .for("update");

    let realizedPnlCents = 0;
    let newCash: number;

    if (input.side === "buy") {
      if (totalCents > acct.cashCents) throw new TradeError("INSUFFICIENT_FUNDS", "Not enough virtual cash for this order.");
      if (!pos) {
        const [{ n }] = await tx.select({ n: count() }).from(positions).where(eq(positions.userId, input.userId));
        if (n >= LIMITS.maxOpenPositions) throw new TradeError("POSITION_LIMIT", `You can hold up to ${LIMITS.maxOpenPositions} positions.`);
        await tx.insert(positions).values({
          userId: input.userId,
          symbol,
          quantity: qty,
          costBasisCents: totalCents,
          costNative: price * qty,
          currency: quote.currency,
        });
      } else {
        await tx
          .update(positions)
          .set({ quantity: roundQty(pos.quantity + qty), costBasisCents: pos.costBasisCents + totalCents, costNative: pos.costNative + price * qty })
          .where(and(eq(positions.userId, input.userId), eq(positions.symbol, symbol)));
      }
      newCash = acct.cashCents - totalCents;
    } else {
      if (!pos || pos.quantity + EPS < qty) {
        throw new TradeError("INSUFFICIENT_SHARES", `You hold ${pos ? pos.quantity : 0} of ${symbol}.`);
      }
      const remaining = roundQty(pos.quantity - qty);
      const fraction = Math.min(1, qty / pos.quantity);
      const costPortion = remaining <= EPS ? pos.costBasisCents : Math.round(pos.costBasisCents * fraction);
      realizedPnlCents = totalCents - costPortion;
      if (remaining <= EPS) {
        await tx.delete(positions).where(and(eq(positions.userId, input.userId), eq(positions.symbol, symbol)));
      } else {
        await tx
          .update(positions)
          .set({ quantity: remaining, costBasisCents: pos.costBasisCents - costPortion, costNative: pos.costNative * (1 - fraction) })
          .where(and(eq(positions.userId, input.userId), eq(positions.symbol, symbol)));
      }
      newCash = acct.cashCents + totalCents;
    }

    await tx.update(accounts).set({ cashCents: newCash, updatedAt: new Date() }).where(eq(accounts.userId, input.userId));

    const [trade] = await tx
      .insert(trades)
      .values({
        userId: input.userId,
        symbol,
        side: input.side,
        quantity: qty,
        price,
        currency: quote.currency,
        fxRate: fx.rate,
        orderType: input.orderType ?? "market",
        totalCents,
        realizedPnlCents,
        priceSource: quote.source,
      })
      .returning({ id: trades.id });

    await tx.insert(cashLedger).values({
      userId: input.userId,
      kind: input.side === "buy" ? "trade_buy" : "trade_sell",
      amountCents: input.side === "buy" ? -totalCents : totalCents,
      balanceAfterCents: newCash,
      currency: acct.currency,
      note: `${input.side === "buy" ? "Bought" : "Sold"} ${qty} ${symbol} @ ${price} ${quote.currency}`,
      tradeId: trade.id,
    });

    await logActivity(tx, {
      userId: input.userId,
      action: `trade.${input.side}`,
      detail: { symbol, quantity: qty, price, currency: quote.currency, fxRate: fx.rate, totalCents, realizedPnlCents, orderType: input.orderType ?? "market" },
    });

    return {
      id: trade.id,
      symbol,
      side: input.side,
      quantity: qty,
      price,
      currency: quote.currency,
      fxRate: fx.rate,
      accountCurrency: acct.currency,
      totalCents,
      realizedPnlCents,
      cashAfterCents: newCash,
      priceSource: quote.source,
    };
  });
}
