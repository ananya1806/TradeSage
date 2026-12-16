"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { TradeError } from "@/lib/trading";
import { placeTrade } from "@/lib/tradeClient";
import { OrderError, cancelOrder, placeBracket, placeOrder } from "@/lib/orders";
import { formatMoney, formatPrice, formatQty } from "@/lib/money";
import { getQuote, normalizeSymbol } from "@/lib/market";
import type { FormState } from "./types";

const optionalPrice = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? Number(v) : undefined))
  .refine((v) => v === undefined || (Number.isFinite(v) && v > 0), "Enter a valid price.");

const orderSchema = z.object({
  symbol: z.string(),
  side: z.enum(["buy", "sell"]),
  orderType: z.enum(["market", "limit", "stop"]).default("market"),
  quantity: z.coerce.number().positive("Enter a quantity greater than zero."),
  price: optionalPrice,
  stopLoss: optionalPrice,
  takeProfit: optionalPrice,
  /** One id per intended order. Sending the same id again can never trade twice. */
  requestId: z.string().trim().optional(),
});

/** The browser sends what to trade, never the price of a market order: that is always taken server-side. */
export async function placeOrderAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Your session expired. Please log in again." };
  const parsed = orderSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid order." };
  const { side, orderType, quantity, price, stopLoss, takeProfit } = parsed.data;
  const requestId = parsed.data.requestId || undefined;
  const symbol = normalizeSymbol(parsed.data.symbol);
  if (!symbol) return { error: "Invalid symbol." };
  const db = await getDb();

  try {
    if (orderType !== "market") {
      if (!price) return { error: `Enter a ${orderType} price.` };
      const o = await placeOrder(db, { userId: user.id, symbol, side, type: orderType, quantity, triggerPrice: price });
      revalidatePath("/", "layout");
      return o.status === "filled"
        ? { ok: `${orderType === "limit" ? "Limit" : "Stop"} order filled immediately.` }
        : { ok: `${orderType === "limit" ? "Limit" : "Stop"} ${side} ${formatQty(quantity)} ${symbol} @ ${formatPrice(price, o.currency)} is working.` };
    }
    const quote = await getQuote(symbol);
    if (quote.marketState !== "open") {
      // Standard broker behaviour: queue it as an after-market order (AMO) for the next open.
      await placeOrder(db, { userId: user.id, symbol, side, type: "market", quantity, triggerPrice: quote.price });
      revalidatePath("/", "layout");
      return {
        ok: `Market closed: ${side} ${formatQty(quantity)} ${symbol} is queued and will fill at the next open (after-market order).${stopLoss || takeProfit ? " Add stop-loss / take-profit once it fills." : ""}`,
      };
    }
    const r = await placeTrade(db, { userId: user.id, symbol, side, quantity, requestId });
    let extra = r.replayed ? " This order was already placed, so nothing was repeated." : "";
    if (!r.replayed && side === "buy" && (stopLoss || takeProfit)) {
      try {
        await placeBracket(db, { userId: user.id, symbol, quantity: r.quantity, stopLoss, takeProfit });
        extra = " Stop-loss / take-profit set.";
      } catch (e) {
        extra = ` Bracket not set: ${e instanceof Error ? e.message : "error"}`;
      }
    }
    revalidatePath("/", "layout");
    const verb = r.side === "buy" ? "Bought" : "Sold";
    const pnl = r.side === "sell" ? ` · P&L ${r.realizedPnlCents >= 0 ? "+" : "−"}${formatMoney(Math.abs(r.realizedPnlCents), r.accountCurrency)}` : "";
    return { ok: `${verb} ${formatQty(r.quantity)} ${r.symbol} @ ${formatPrice(r.price, r.currency)}${pnl}.${extra}` };
  } catch (e) {
    if (e instanceof TradeError || e instanceof OrderError) return { error: e.message };
    console.error("order failed", e);
    return { error: "Order failed. Nothing was changed. Please try again." };
  }
}

export async function bracketAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  const parsed = z
    .object({ symbol: z.string(), quantity: z.coerce.number().positive(), stopLoss: optionalPrice, takeProfit: optionalPrice })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  try {
    await placeBracket(await getDb(), { userId: user.id, ...parsed.data });
    revalidatePath("/", "layout");
    return { ok: "Protection orders placed." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not place orders." };
  }
}

export async function cancelOrderAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!user || !id.success) return;
  await cancelOrder(await getDb(), user.id, id.data);
  revalidatePath("/", "layout");
}
