import type { Db } from "@/db";
import {
  deletePartition,
  getItem,
  newId,
  nowIso,
  putItem,
  putTx,
  queryAll,
  row,
  timeKey,
  transact,
  updateTx,
  withRetry,
  type TransactItem,
} from "@/db/dynamo";
import type { LedgerKind, LedgerRow, UserItem } from "@/db/rows";
import { activityTx } from "./activity";
import { getFxRate, isAccountCurrency, type FxFn } from "./market/fx";

export const DEFAULT_SIGNUP_GRANT_CENTS = 10_000_000; // $100,000 in USD; converted for other account currencies

export async function getSignupGrantCents(db: Db): Promise<number> {
  const item = await getItem<{ value: string }>(db, "settings", { key: "signup_grant_usd_cents" });
  const parsed = item ? Number(item.value) : NaN;
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : DEFAULT_SIGNUP_GRANT_CENTS;
}

export async function setSignupGrantCents(db: Db, cents: number): Promise<void> {
  await putItem(db, "settings", { key: "signup_grant_usd_cents", value: String(cents), updatedAt: nowIso() });
}

/** The user item with its wallet, read strongly consistent so balances are never stale. */
export async function getUserItem(db: Db, userId: string, consistent = true): Promise<UserItem | null> {
  return getItem<UserItem>(db, "users", { id: userId }, consistent);
}

type LedgerInput = {
  userId: string;
  kind: LedgerKind;
  amountCents: number;
  balanceAfterCents: number;
  currency: string;
  originalCurrency?: string | null;
  originalAmountCents?: number | null;
  note?: string | null;
  tradeId?: string | null;
  createdAt?: string;
};

export function ledgerTx(db: Db, input: LedgerInput): TransactItem {
  const id = newId();
  const createdAt = input.createdAt ?? nowIso();
  return putTx(db, "ledger", {
    userId: input.userId,
    sk: timeKey(createdAt, id),
    id,
    kind: input.kind,
    amountCents: input.amountCents,
    balanceAfterCents: input.balanceAfterCents,
    currency: input.currency,
    originalCurrency: input.originalCurrency ?? null,
    originalAmountCents: input.originalAmountCents ?? null,
    note: input.note ?? null,
    tradeId: input.tradeId ?? null,
    createdAt,
  });
}

/**
 * Writes wallet fields back only if nobody changed the wallet since `u` was read
 * (the version did not move). Every wallet change bumps the version.
 */
export function walletTx(db: Db, u: UserItem, set: Record<string, unknown>, remove: string[] = []): TransactItem {
  const version = u.version ?? 0;
  return updateTx(db, "users", { id: u.id }, {
    set: { ...set, version: version + 1, updatedAt: nowIso() },
    remove,
    condition: "attribute_exists(#id) AND #ver = :ver",
    names: { "#id": "id", "#ver": "version" },
    values: { ":ver": version },
  });
}

/** Creates the wallet in the chosen currency and records the welcome grant as its first entry. */
export async function createWallet(db: Db, userId: string, grantUsdCents: number, currency = "USD", fxFn: FxFn = getFxRate): Promise<number> {
  const { rate } = await fxFn("USD", currency);
  const cents = Math.round(grantUsdCents * rate);
  await transact(db, [
    updateTx(db, "users", { id: userId }, {
      set: { cashCents: cents, currency, version: 0, positionCount: 0, tradeCount: 0, currencyEpoch: null, updatedAt: nowIso() },
      condition: "attribute_exists(#id) AND attribute_not_exists(#cash)",
      names: { "#id": "id", "#cash": "cashCents" },
    }),
    ledgerTx(db, {
      userId,
      kind: "signup_grant",
      amountCents: cents,
      balanceAfterCents: cents,
      currency,
      originalCurrency: currency === "USD" ? null : "USD",
      originalAmountCents: currency === "USD" ? null : grantUsdCents,
      note: "Welcome credits",
    }),
  ]);
  return cents;
}

export async function getAccount(db: Db, userId: string): Promise<{ cashCents: number; currency: string }> {
  const u = await getUserItem(db, userId);
  return u && u.cashCents !== undefined ? { cashCents: u.cashCents, currency: u.currency ?? "USD" } : { cashCents: 0, currency: "USD" };
}

async function walletOrThrow(db: Db, userId: string): Promise<UserItem & { cashCents: number; currency: string }> {
  const u = await getUserItem(db, userId);
  if (!u || u.cashCents === undefined) throw new Error("Account not found");
  return u as UserItem & { cashCents: number; currency: string };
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
  return withRetry(async () => {
    const acct = await walletOrThrow(db, input.userId);
    const newCash = acct.cashCents + input.amountCents;
    if (newCash < 0) throw new Error("This debit would make the balance negative.");
    const foreign = input.originalCurrency !== acct.currency;
    await transact(db, [
      walletTx(db, acct, { cashCents: newCash }),
      ledgerTx(db, {
        userId: input.userId,
        kind: input.amountCents >= 0 ? "admin_grant" : "admin_debit",
        amountCents: input.amountCents,
        balanceAfterCents: newCash,
        currency: acct.currency,
        originalCurrency: foreign ? input.originalCurrency : null,
        originalAmountCents: foreign ? input.originalCents : null,
        note: input.note || null,
      }),
      activityTx(db, {
        userId: input.userId,
        actorId: input.actorId,
        action: input.amountCents >= 0 ? "admin.credits_granted" : "admin.credits_debited",
        detail: { amountCents: input.amountCents, currency: acct.currency, originalCurrency: input.originalCurrency, originalCents: input.originalCents, note: input.note },
      }),
    ]);
    return { balance: newCash, currency: acct.currency };
  });
}

/** Sets the balance to an exact target (account currency) by posting the difference. */
export async function refillTo(db: Db, input: { userId: string; actorId: string; targetCents: number; note: string }): Promise<number> {
  return withRetry(async () => {
    const acct = await walletOrThrow(db, input.userId);
    const delta = input.targetCents - acct.cashCents;
    await transact(db, [
      walletTx(db, acct, { cashCents: input.targetCents }),
      ledgerTx(db, {
        userId: input.userId,
        kind: "admin_refill",
        amountCents: delta,
        balanceAfterCents: input.targetCents,
        currency: acct.currency,
        note: input.note || "Balance refilled by admin",
      }),
      activityTx(db, { userId: input.userId, actorId: input.actorId, action: "admin.refilled", detail: { targetCents: input.targetCents, deltaCents: delta, currency: acct.currency } }),
    ]);
    return input.targetCents;
  });
}

/**
 * Converts the whole wallet to another currency at the live rate. Only allowed with no open
 * positions or orders, so cost basis never mixes currencies. This also resets the P&L baseline.
 */
export async function changeAccountCurrency(db: Db, userId: string, currency: string, fxFn: FxFn = getFxRate): Promise<void> {
  if (!isAccountCurrency(currency)) throw new Error("Unsupported currency.");
  const current = await walletOrThrow(db, userId);
  const openOrders = await queryAll(db, "orders", "#u = :u", {
    FilterExpression: "#s = :open",
    ExpressionAttributeNames: { "#u": "userId", "#s": "status" },
    values: { ":u": userId, ":open": "open" },
  });
  if ((current.positionCount ?? 0) > 0 || openOrders.length > 0) throw new Error("Close all positions and cancel open orders before switching currency.");
  if (current.currency === currency) return;
  const { rate } = await fxFn(current.currency, currency);
  await withRetry(async () => {
    const acct = await walletOrThrow(db, userId);
    if (acct.currency !== current.currency) throw new Error("Please retry.");
    if ((acct.positionCount ?? 0) > 0) throw new Error("Close all positions and cancel open orders before switching currency.");
    const converted = Math.round(acct.cashCents * rate);
    const at = nowIso();
    await transact(db, [
      walletTx(db, acct, { cashCents: converted, currency, currencyEpoch: at }),
      ledgerTx(db, {
        userId,
        kind: "fx_conversion",
        amountCents: converted,
        balanceAfterCents: converted,
        currency,
        originalCurrency: acct.currency,
        originalAmountCents: acct.cashCents,
        note: `Converted ${acct.currency} to ${currency} at ${rate.toFixed(6)}`,
        createdAt: at,
      }),
      activityTx(db, { userId, action: "account.currency_changed", detail: { from: acct.currency, to: currency, rate } }),
    ]);
  });
}

export async function getLedger(db: Db, userId: string, limit = 200): Promise<LedgerRow[]> {
  const items = await queryAll(db, "ledger", "#u = :u", {
    ExpressionAttributeNames: { "#u": "userId" },
    values: { ":u": userId },
    ScanIndexForward: false,
    max: limit,
  });
  return items.map((i) => row<LedgerRow>(i));
}

/** When the current currency period started (last conversion), or null if never converted. */
export async function currencyEpoch(db: Db, userId: string): Promise<Date | null> {
  const u = await getUserItem(db, userId);
  return u?.currencyEpoch ? new Date(u.currencyEpoch) : null;
}

/**
 * Net cash put in by grants, refills and debits since the current currency period began
 * (a currency conversion counts as the new opening deposit). Trading is excluded.
 */
export async function getNetDepositsCents(db: Db, userId: string): Promise<number> {
  const epoch = await currencyEpoch(db, userId);
  const items = await queryAll<{ amountCents: number }>(db, "ledger", epoch ? "#u = :u AND #sk >= :since" : "#u = :u", {
    FilterExpression: "NOT (#k IN (:buy, :sell))",
    ProjectionExpression: "amountCents",
    ExpressionAttributeNames: { "#u": "userId", "#k": "kind", ...(epoch ? { "#sk": "sk" } : {}) },
    values: { ":u": userId, ":buy": "trade_buy", ":sell": "trade_sell", ...(epoch ? { ":since": epoch.toISOString() } : {}) },
    ConsistentRead: true,
  });
  return items.reduce((s, i) => s + Number(i.amountCents), 0);
}

/**
 * Wipes a user's trading history and gives them the current welcome credits again, as if they had
 * just signed up. The currency, profile, watchlist and saved indicators are kept.
 *
 * DynamoDB transactions hold at most 100 items, so history is deleted in batches first and the
 * fresh balance is written last, in one transaction. If a reset stops part-way, running it
 * again finishes the job.
 */
export async function resetAccount(db: Db, userId: string, fxFn: FxFn = getFxRate): Promise<number> {
  const grantUsd = await getSignupGrantCents(db);
  const { currency } = await walletOrThrow(db, userId);
  const { rate } = await fxFn("USD", currency);
  const cents = Math.round(grantUsd * rate);

  await deletePartition(db, "ledger", "userId", userId, "sk");
  await deletePartition(db, "trades", "userId", userId, "sk");
  await deletePartition(db, "orders", "userId", userId, "id");
  await deletePartition(db, "positions", "userId", userId, "symbol");
  await deletePartition(db, "predictions", "userId", userId, "id");
  await deletePartition(db, "alerts", "userId", userId, "id");
  await deletePartition(db, "scenarios", "userId", userId, "id");

  await withRetry(async () => {
    const acct = await walletOrThrow(db, userId);
    await transact(db, [
      walletTx(db, acct, { cashCents: cents, positionCount: 0, tradeCount: 0, currencyEpoch: null }),
      ledgerTx(db, {
        userId,
        kind: "signup_grant",
        amountCents: cents,
        balanceAfterCents: cents,
        currency,
        originalCurrency: currency === "USD" ? null : "USD",
        originalAmountCents: currency === "USD" ? null : grantUsd,
        note: "Account reset: fresh welcome credits",
      }),
      activityTx(db, { userId, actorId: userId, action: "account.reset", detail: { currency, cents } }),
    ]);
  });
  return cents;
}
