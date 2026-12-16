import type { Db } from "@/db";
import { ConflictError, getItem, newId, nowIso, putTx, timeKey, transact, updateTx, withRetry, type TransactItem } from "@/db/dynamo";
import { getUserItem, ledgerTx, walletTx } from "./wallet";
import { SymbolError, getQuote, normalizeSymbol } from "./market";
import { allowsFractional, isTradable } from "./market/catalog";
import { getFxRate, type FxFn } from "./market/fx";
import type { Quote } from "./market/types";
import { activityTx } from "./activity";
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
  | "MARKET_CLOSED"
  | "INVALID_REQUEST"
  | "REQUEST_REUSED"
  | "PRICE_UNAVAILABLE"
  | "FX_UNAVAILABLE";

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
  /**
   * Client-chosen id (8 to 64 letters, digits, `_` or `-`). Sending the same id again returns the
   * first result and never trades twice; reusing it for a different order is refused.
   */
  requestId?: string;
  /**
   * Extra writes to commit in the same transaction as the trade (given the new trade id). The order
   * matcher uses it to mark the order filled atomically with the trade that fills it.
   */
  alsoWrite?: (tradeId: string) => TransactItem[];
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
  /** True when this is the stored result of an earlier request with the same `requestId`. */
  replayed?: boolean;
};

type QuoteFn = (symbol: string) => Promise<Quote>;
type PositionItem = { quantity: number; costBasisCents: number; costNative: number };

const QTY_SCALE = 1e8;
const EPS = 1e-9;
export const roundQty = (q: number) => Math.round(q * QTY_SCALE) / QTY_SCALE;

const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
const IDEMPOTENCY_TTL_SECONDS = 86_400;

type StoredRequest = { requestKey: string; fingerprint: string; result: TradeResult };

/** The stored result of an earlier request with this key, or null when the key is new. */
async function findReplay(db: Db, requestKey: string, fingerprint: string): Promise<TradeResult | null> {
  const hit = await getItem<StoredRequest>(db, "idempotency", { requestKey }, true);
  if (!hit) return null;
  if (hit.fingerprint !== fingerprint) throw new TradeError("REQUEST_REUSED", "This request ID was already used for a different order.");
  return { ...hit.result, replayed: true };
}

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
 * Cash, position, trade, ledger entry and audit entry are written in one DynamoDB transaction,
 * conditional on the account version, so concurrent orders cannot overspend cash or oversell a position.
 */
export async function executeTrade(db: Db, input: TradeInput, quoteFn: QuoteFn = getQuote, fxFn: FxFn = getFxRate): Promise<TradeResult> {
  const symbol = normalizeSymbol(input.symbol);
  if (!symbol) throw new TradeError("INVALID_SYMBOL", "Enter a valid symbol.");

  // A repeated request must not trade again, so look for its stored result before any network call.
  if (input.requestId !== undefined && !REQUEST_ID.test(input.requestId)) {
    throw new TradeError("INVALID_REQUEST", "The request ID must be 8 to 64 letters, digits, underscores or hyphens.");
  }
  const requestKey = input.requestId === undefined ? null : `${input.userId}#${input.requestId}`;
  const fingerprint = `${symbol}|${input.side}|${roundQty(input.quantity)}|${input.orderType ?? "market"}`;
  if (requestKey) {
    const replay = await findReplay(db, requestKey, fingerprint);
    if (replay) return replay;
  }

  // Network calls happen before the transaction so a slow upstream never holds a lock.
  let quote: Awaited<ReturnType<QuoteFn>>;
  try {
    quote = await quoteFn(symbol);
  } catch (e) {
    // Only instruments the data source recognises can be traded.
    if (e instanceof SymbolError) throw new TradeError(e.code === "unavailable" ? "PRICE_UNAVAILABLE" : "UNKNOWN_SYMBOL", e.message);
    throw e;
  }
  // Never trade at an invented price: when the feed is down the app shows a labelled simulation, which is for display only.
  if (quote.source !== "live") throw new TradeError("PRICE_UNAVAILABLE", "Live prices are unavailable right now, so trading is paused. Please try again in a moment.");
  if (!isTradable(quote.type)) throw new TradeError("NOT_TRADABLE", "Indices cannot be traded directly. Trade an ETF or future that tracks it.");
  // Like a real broker: no instant fills while the exchange is shut. Callers queue the order instead.
  if (quote.marketState !== "open" && !input.allowClosedMarket) {
    throw new TradeError("MARKET_CLOSED", "The market is closed. Your order can be queued to execute at the next open.");
  }
  const qtyError = validateQuantity(input.quantity, allowsFractional(quote.type));
  if (qtyError) throw new TradeError("INVALID_QUANTITY", qtyError);
  const qty = roundQty(input.quantity);

  const acctInfo = await getUserItem(db, input.userId);
  if (!acctInfo || acctInfo.cashCents === undefined) throw new TradeError("NO_ACCOUNT", "Account not found.");
  const accountCurrency = acctInfo.currency ?? "USD";
  const fx = await fxFn(quote.currency, accountCurrency);
  // The reference rates used to render balances are approximate and must never settle a trade.
  if (quote.currency !== accountCurrency && !fx.live) throw new TradeError("FX_UNAVAILABLE", "Live exchange rates are unavailable right now, so this trade can't be converted. Please try again in a moment.");
  const price = quote.price;
  const totalCents = Math.round(price * qty * fx.rate * 100);
  if (totalCents <= 0) throw new TradeError("INVALID_QUANTITY", "Order value is too small.");

  // Optimistic concurrency instead of row locks: read the wallet and the position, then write
  // everything in one DynamoDB transaction that only succeeds if the wallet version is unchanged.
  // A concurrent trade on the same account bumps the version, so this attempt re-runs on fresh data.
  try {
    return await withRetry(async () => {
      // An identical request may have committed since the last attempt; if so, return its result.
      if (requestKey) {
        const replay = await findReplay(db, requestKey, fingerprint);
        if (replay) return replay;
      }
      const acct = await getUserItem(db, input.userId);
      if (!acct || acct.cashCents === undefined) throw new TradeError("NO_ACCOUNT", "Account not found.");
      if ((acct.currency ?? "USD") !== accountCurrency) throw new TradeError("STALE_ACCOUNT", "Your account currency just changed. Please retry.");
      const pos = await getItem<PositionItem>(db, "positions", { userId: input.userId, symbol }, true);

      const writes: TransactItem[] = [];
      let realizedPnlCents = 0;
      let newCash: number;
      let positionCount = acct.positionCount ?? 0;
      const now = nowIso();

      if (input.side === "buy") {
        if (totalCents > acct.cashCents) throw new TradeError("INSUFFICIENT_FUNDS", "Not enough virtual cash for this order.");
        if (!pos) {
          if (positionCount >= LIMITS.maxOpenPositions) throw new TradeError("POSITION_LIMIT", `You can hold up to ${LIMITS.maxOpenPositions} positions.`);
          positionCount++;
          writes.push(
            putTx(db, "positions", { userId: input.userId, symbol, quantity: qty, costBasisCents: totalCents, costNative: price * qty, currency: quote.currency, openedAt: now }, "attribute_not_exists(userId)"),
          );
        } else {
          writes.push(
            updateTx(db, "positions", { userId: input.userId, symbol }, {
              set: { quantity: roundQty(pos.quantity + qty), costBasisCents: pos.costBasisCents + totalCents, costNative: pos.costNative + price * qty },
              condition: "#q = :q",
              names: { "#q": "quantity" },
              values: { ":q": pos.quantity },
            }),
          );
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
          positionCount = Math.max(0, positionCount - 1);
          writes.push({
            Delete: { TableName: db.t("positions"), Key: { userId: input.userId, symbol }, ConditionExpression: "#q = :q", ExpressionAttributeNames: { "#q": "quantity" }, ExpressionAttributeValues: { ":q": pos.quantity } },
          });
        } else {
          writes.push(
            updateTx(db, "positions", { userId: input.userId, symbol }, {
              set: { quantity: remaining, costBasisCents: pos.costBasisCents - costPortion, costNative: pos.costNative * (1 - fraction) },
              condition: "#q = :q",
              names: { "#q": "quantity" },
              values: { ":q": pos.quantity },
            }),
          );
        }
        newCash = acct.cashCents + totalCents;
      }

      const tradeId = newId();
      if (input.alsoWrite) writes.push(...input.alsoWrite(tradeId));
      writes.push(walletTx(db, acct, { cashCents: newCash, positionCount, tradeCount: (acct.tradeCount ?? 0) + 1 }));
      writes.push(
        putTx(db, "trades", {
          userId: input.userId,
          sk: timeKey(now, tradeId),
          id: tradeId,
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
          createdAt: now,
        }),
      );
      writes.push(
        ledgerTx(db, {
          userId: input.userId,
          kind: input.side === "buy" ? "trade_buy" : "trade_sell",
          amountCents: input.side === "buy" ? -totalCents : totalCents,
          balanceAfterCents: newCash,
          currency: acct.currency ?? "USD",
          note: `${input.side === "buy" ? "Bought" : "Sold"} ${qty} ${symbol} @ ${price} ${quote.currency}`,
          tradeId,
          createdAt: now,
        }),
      );
      writes.push(
        activityTx(db, {
          userId: input.userId,
          action: `trade.${input.side}`,
          detail: { symbol, quantity: qty, price, currency: quote.currency, fxRate: fx.rate, totalCents, realizedPnlCents, orderType: input.orderType ?? "market" },
        }),
      );

      const result: TradeResult = {
        id: tradeId,
        symbol,
        side: input.side,
        quantity: qty,
        price,
        currency: quote.currency,
        fxRate: fx.rate,
        accountCurrency: acct.currency ?? "USD",
        totalCents,
        realizedPnlCents,
        cashAfterCents: newCash,
        priceSource: quote.source,
      };
      // Written in the same transaction as the trade: if another request with this id got there
      // first, the whole transaction is refused, nothing is traded, and the retry returns its result.
      if (requestKey) {
        writes.push(
          putTx(
            db,
            "idempotency",
            { requestKey, fingerprint, result, createdAt: now, expiresAt: Math.floor(Date.now() / 1000) + IDEMPOTENCY_TTL_SECONDS },
            "attribute_not_exists(requestKey)",
          ),
        );
      }
      await transact(db, writes);
      return result;
    });
  } catch (e) {
    if (e instanceof ConflictError) throw new TradeError("STALE_ACCOUNT", e.message);
    throw e;
  }
}
