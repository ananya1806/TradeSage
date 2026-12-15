import type { Db } from "@/db";
import { countQuery, deleteItem, deletePartition, getItem, newId, nowIso, putTx, queryAll, row, transact, updateItem } from "@/db/dynamo";
import type { ActivityRow, LedgerRow, UserItem, UserRow } from "@/db/rows";
import { hashPassword, verifyPassword } from "./auth";
import { createWallet, getLedger, getSignupGrantCents } from "./wallet";
import { logActivity } from "./activity";

export class AccountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountError";
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Creates the user item and claims the email address in one transaction. DynamoDB has no unique
 * constraint, so the `emails` table (keyed by address) plays that part.
 */
export async function createUserItem(db: Db, input: { email: string; name: string; passwordHash: string; role?: UserRow["role"]; tier?: UserRow["tier"] }): Promise<string> {
  const id = newId();
  const email = normalizeEmail(input.email);
  const now = nowIso();
  try {
    await transact(db, [
      putTx(db, "emails", { email, userId: id }, "attribute_not_exists(userId)"),
      putTx(db, "users", {
        id,
        email,
        name: input.name.trim(),
        passwordHash: input.passwordHash,
        role: input.role ?? "user",
        tier: input.tier ?? "free",
        disabled: false,
        createdAt: now,
        lastLoginAt: now,
      }),
    ]);
  } catch (e) {
    if ((e as Error).name === "TransactionCanceledException") throw new AccountError("An account with this email already exists.");
    throw e;
  }
  return id;
}

export async function findUserIdByEmail(db: Db, email: string): Promise<string | null> {
  const item = await getItem<{ userId: string }>(db, "emails", { email: normalizeEmail(email) });
  return item?.userId ?? null;
}

export async function getUser(db: Db, userId: string): Promise<UserRow | null> {
  const item = await getItem<UserItem>(db, "users", { id: userId }, true);
  return item ? row<UserRow>(item) : null;
}

export async function updateUser(db: Db, userId: string, set: Partial<Pick<UserRow, "name" | "passwordHash" | "role" | "tier" | "disabled">> & { lastLoginAt?: string }): Promise<void> {
  await updateItem(db, "users", { id: userId }, { set, condition: "attribute_exists(#id)", names: { "#id": "id" } });
}

export async function registerUser(db: Db, input: { email: string; name: string; password: string; currency?: string }) {
  const email = normalizeEmail(input.email);
  if (await findUserIdByEmail(db, email)) throw new AccountError("An account with this email already exists.");

  const passwordHash = await hashPassword(input.password);
  const grant = await getSignupGrantCents(db);
  const id = await createUserItem(db, { email, name: input.name, passwordHash });
  const currency = input.currency ?? "USD";
  const granted = await createWallet(db, id, grant, currency);
  await logActivity(db, { userId: id, action: "auth.registered", detail: { grantCents: granted, currency } });
  return id;
}

export async function authenticate(db: Db, email: string, password: string): Promise<string | null> {
  const userId = await findUserIdByEmail(db, email);
  const user = userId ? await getItem<UserItem>(db, "users", { id: userId }, true) : null;
  // Verify even when the user is unknown so response timing does not reveal which emails exist.
  const ok = await verifyPassword(password, user?.passwordHash ?? "scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA==$AAAA");
  if (!user || !ok || user.disabled) return null;
  await updateUser(db, user.id, { lastLoginAt: nowIso() });
  await logActivity(db, { userId: user.id, action: "auth.login" });
  return user.id;
}

/** Permanently deletes a user and everything they own. Used by the admin console. */
export async function deleteUser(db: Db, userId: string, actorId: string): Promise<void> {
  const user = await getItem<UserItem>(db, "users", { id: userId }, true);
  await logActivity(db, { actorId, userId: null, action: "admin.user_deleted", detail: { deletedUserId: userId } });
  await deletePartition(db, "ledger", "userId", userId, "sk");
  await deletePartition(db, "trades", "userId", userId, "sk");
  await deletePartition(db, "orders", "userId", userId, "id");
  await deletePartition(db, "positions", "userId", userId, "symbol");
  await deletePartition(db, "predictions", "userId", userId, "id");
  await deletePartition(db, "alerts", "userId", userId, "id");
  await deletePartition(db, "scenarios", "userId", userId, "id");
  await deletePartition(db, "watchlist", "userId", userId, "symbol");
  await deletePartition(db, "indicators", "userId", userId, "id");
  await deletePartition(db, "activity", "owner", userId, "sk");
  if (user) await deleteItem(db, "emails", { email: user.email });
  await deleteItem(db, "users", { id: userId });
}

export async function setDisabled(db: Db, userId: string, actorId: string, disabled: boolean): Promise<void> {
  await updateUser(db, userId, { disabled });
  await logActivity(db, { userId, actorId, action: disabled ? "admin.user_disabled" : "admin.user_enabled" });
}

export async function getUserOverview(db: Db, userId: string) {
  const item = await getItem<UserItem>(db, "users", { id: userId }, true);
  if (!item) return null;
  const user = row<UserRow>(item);
  const byUser = { ExpressionAttributeNames: { "#u": "userId" }, values: { ":u": userId } };
  const trades = await queryAll<{ realizedPnlCents: number }>(db, "trades", "#u = :u", { ...byUser, ProjectionExpression: "realizedPnlCents" });
  const [predictionCount, watchCount, positionCount] = await Promise.all([
    countQuery(db, "predictions", "#u = :u", byUser),
    countQuery(db, "watchlist", "#u = :u", byUser),
    countQuery(db, "positions", "#u = :u", byUser),
  ]);
  return {
    user,
    cashCents: item.cashCents ?? 0,
    currency: item.currency ?? "USD",
    tradeCount: trades.length,
    realizedPnlCents: trades.reduce((s, t) => s + Number(t.realizedPnlCents), 0),
    predictionCount,
    watchCount,
    positionCount,
  };
}

export async function getUserActivity(db: Db, userId: string, limit = 100): Promise<ActivityRow[]> {
  const items = await queryAll(db, "activity", "#o = :o", { ExpressionAttributeNames: { "#o": "owner" }, values: { ":o": userId }, ScanIndexForward: false, max: limit });
  return items.map((i) => row<ActivityRow>(i));
}

export async function listLedgerForAdmin(db: Db, userId: string): Promise<LedgerRow[]> {
  return getLedger(db, userId, 200);
}
