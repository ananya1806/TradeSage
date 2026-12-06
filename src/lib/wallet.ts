import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { accounts, alerts, cashLedger, orders, positions, predictions, scenarioResults, settings, trades } from "@/db/schema";
import { logActivity } from "./activity";
import { getFxRate, isAccountCurrency, type FxFn } from "./market/fx";

export const DEFAULT_SIGNUP_GRANT_CENTS = 10_000_000; // $100,000 in USD; converted for other account currencies

export async function getSignupGrantCents(db: Db): Promise<number> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "signup_grant_usd_cents")).limit(1);
  const parsed = row ? Number(row.value) : NaN;
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : DEFAULT_SIGNUP_GRANT_CENTS;
}

export async function setSignupGrantCents(db: Db, cents: number): Promise<void> {
  await db
    .insert(settings)
    .values({ key: "signup_grant_usd_cents", value: String(cents), updatedAt: new Date() })
    .onConflictDoUpdate({ target: settings.key, set: { value: String(cents), updatedAt: new Date() } });
}

/** Creates the wallet in the chosen currency and records the welcome grant as its first entry. */
export async function createWallet(db: Db, userId: string, grantUsdCents: number, currency = "USD", fxFn: FxFn = getFxRate): Promise<number> {
  const { rate } = await fxFn("USD", currency);
  const cents = Math.round(grantUsdCents * rate);
  await db.transaction(async (tx) => {
    await tx.insert(accounts).values({ userId, cashCents: cents, currency });
    await tx.insert(cashLedger).values({
      userId,
      kind: "signup_grant",
      amountCents: cents,
      balanceAfterCents: cents,
      currency,
      originalCurrency: currency === "USD" ? null : "USD",
      originalAmountCents: currency === "USD" ? null : grantUsdCents,
      note: "Welcome credits",
    });
  });
  return cents;
}

export async function getAccount(db: Db, userId: string): Promise<{ cashCents: number; currency: string }> {
  const [row] = await db.select({ cashCents: accounts.cashCents, currency: accounts.currency }).from(accounts).where(eq(accounts.userId, userId)).limit(1);
  return row ?? { cashCents: 0, currency: "USD" };
}

export type AdjustInput = {
  userId: string;
  actorId: string;
  /** Signed change in account-currency minor units (negative = debit). */
  amountCents: number;
  /** What the admin typed, for the record. */
  originalCurrency: string;
  originalCents: number;
  note: string;
};

/** Admin grant or debit. Debits may not push the balance below zero. */
export async function adjustCredits(db: Db, input: AdjustInput): Promise<{ balance: number; currency: string }> {
  return db.transaction(async (tx) => {
    const [acct] = await tx.select().from(accounts).where(eq(accounts.userId, input.userId)).limit(1).for("update");
    if (!acct) throw new Error("Account not found");
    const newCash = acct.cashCents + input.amountCents;
    if (newCash < 0) throw new Error("This debit would make the balance negative.");
    await tx.update(accounts).set({ cashCents: newCash, updatedAt: new Date() }).where(eq(accounts.userId, input.userId));
    const foreign = input.originalCurrency !== acct.currency;
    await tx.insert(cashLedger).values({
      userId: input.userId,
      kind: input.amountCents >= 0 ? "admin_grant" : "admin_debit",
      amountCents: input.amountCents,
      balanceAfterCents: newCash,
      currency: acct.currency,
      originalCurrency: foreign ? input.originalCurrency : null,
      originalAmountCents: foreign ? input.originalCents : null,
      note: input.note || null,
    });
    await logActivity(tx, {
      userId: input.userId,
      actorId: input.actorId,
      action: input.amountCents >= 0 ? "admin.credits_granted" : "admin.credits_debited",
      detail: { amountCents: input.amountCents, currency: acct.currency, originalCurrency: input.originalCurrency, originalCents: input.originalCents, note: input.note },
    });
    return { balance: newCash, currency: acct.currency };
  });
}

/** Sets the balance to an exact target (account currency) by posting the difference. */
export async function refillTo(db: Db, input: { userId: string; actorId: string; targetCents: number; note: string }): Promise<number> {
  return db.transaction(async (tx) => {
    const [acct] = await tx.select().from(accounts).where(eq(accounts.userId, input.userId)).limit(1).for("update");
    if (!acct) throw new Error("Account not found");
    const delta = input.targetCents - acct.cashCents;
    await tx.update(accounts).set({ cashCents: input.targetCents, updatedAt: new Date() }).where(eq(accounts.userId, input.userId));
    await tx.insert(cashLedger).values({
      userId: input.userId,
      kind: "admin_refill",
      amountCents: delta,
      balanceAfterCents: input.targetCents,
      currency: acct.currency,
      note: input.note || "Balance refilled by admin",
    });
    await logActivity(tx, { userId: input.userId, actorId: input.actorId, action: "admin.refilled", detail: { targetCents: input.targetCents, deltaCents: delta, currency: acct.currency } });
    return input.targetCents;
  });
}

/**
 * Converts the whole wallet to another currency at the live rate. Only allowed with no open
 * positions or orders, so cost basis never mixes currencies. This also resets the P&L baseline.
 */
export async function changeAccountCurrency(db: Db, userId: string, currency: string, fxFn: FxFn = getFxRate): Promise<void> {
  if (!isAccountCurrency(currency)) throw new Error("Unsupported currency.");
  const [{ n }] = await db.select({ n: count() }).from(positions).where(eq(positions.userId, userId));
  const [{ o }] = await db.select({ o: count() }).from(orders).where(and(eq(orders.userId, userId), eq(orders.status, "open")));
  if (n > 0 || o > 0) throw new Error("Close all positions and cancel open orders before switching currency.");
  const current = await getAccount(db, userId);
  if (current.currency === currency) return;
  const { rate } = await fxFn(current.currency, currency);
  await db.transaction(async (tx) => {
    const [acct] = await tx.select().from(accounts).where(eq(accounts.userId, userId)).limit(1).for("update");
    if (!acct || acct.currency !== current.currency) throw new Error("Please retry.");
    const converted = Math.round(acct.cashCents * rate);
    await tx.update(accounts).set({ cashCents: converted, currency, updatedAt: new Date() }).where(eq(accounts.userId, userId));
    await tx.insert(cashLedger).values({
      userId,
      kind: "fx_conversion",
      amountCents: converted,
      balanceAfterCents: converted,
      currency,
      originalCurrency: acct.currency,
      originalAmountCents: acct.cashCents,
      note: `Converted ${acct.currency} to ${currency} at ${rate.toFixed(6)}`,
    });
    await logActivity(tx, { userId, action: "account.currency_changed", detail: { from: acct.currency, to: currency, rate } });
  });
}

export async function getLedger(db: Db, userId: string, limit = 200) {
  return db.select().from(cashLedger).where(eq(cashLedger.userId, userId)).orderBy(desc(cashLedger.createdAt)).limit(limit);
}

/** When the current currency period started (last conversion), or null if never converted. */
export async function currencyEpoch(db: Db, userId: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: cashLedger.createdAt })
    .from(cashLedger)
    .where(and(eq(cashLedger.userId, userId), eq(cashLedger.kind, "fx_conversion")))
    .orderBy(desc(cashLedger.createdAt))
    .limit(1);
  return row?.at ?? null;
}

/**
 * Net cash put in by grants, refills and debits since the current currency period began
 * (a currency conversion counts as the new opening deposit). Trading is excluded.
 */
export async function getNetDepositsCents(db: Db, userId: string): Promise<number> {
  const epoch = await currencyEpoch(db, userId);
  const conds = [eq(cashLedger.userId, userId), sql`${cashLedger.kind} not in ('trade_buy', 'trade_sell')`];
  if (epoch) conds.push(gte(cashLedger.createdAt, epoch));
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${cashLedger.amountCents}), 0)::float8` })
    .from(cashLedger)
    .where(and(...conds));
  return Number(row?.total ?? 0);
}

/**
 * Wipes a user's trading history and gives them the current welcome credits again, as if they had
 * just signed up. The currency, profile, watchlist and saved indicators are kept. Everything
 * happens in one transaction, so a failure leaves the account exactly as it was.
 */
export async function resetAccount(db: Db, userId: string, fxFn: FxFn = getFxRate): Promise<number> {
  const grantUsd = await getSignupGrantCents(db);
  const { currency } = await getAccount(db, userId);
  const { rate } = await fxFn("USD", currency);
  const cents = Math.round(grantUsd * rate);
  await db.transaction(async (tx) => {
    await tx.select().from(accounts).where(eq(accounts.userId, userId)).limit(1).for("update");
    await tx.delete(cashLedger).where(eq(cashLedger.userId, userId));
    await tx.delete(trades).where(eq(trades.userId, userId));
    await tx.delete(orders).where(eq(orders.userId, userId));
    await tx.delete(positions).where(eq(positions.userId, userId));
    await tx.delete(predictions).where(eq(predictions.userId, userId));
    await tx.delete(alerts).where(eq(alerts.userId, userId));
    await tx.delete(scenarioResults).where(eq(scenarioResults.userId, userId));
    await tx.update(accounts).set({ cashCents: cents, updatedAt: new Date() }).where(eq(accounts.userId, userId));
    await tx.insert(cashLedger).values({
      userId,
      kind: "signup_grant",
      amountCents: cents,
      balanceAfterCents: cents,
      currency,
      originalCurrency: currency === "USD" ? null : "USD",
      originalAmountCents: currency === "USD" ? null : grantUsd,
      note: "Account reset: fresh welcome credits",
    });
    await logActivity(tx, { userId, actorId: userId, action: "account.reset", detail: { currency, cents } });
  });
  return cents;
}
