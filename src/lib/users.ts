import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { accounts, activityLog, cashLedger, positions, predictions, trades, users, watchlist } from "@/db/schema";
import { hashPassword, verifyPassword } from "./auth";
import { createWallet, getSignupGrantCents } from "./wallet";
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

export async function registerUser(db: Db, input: { email: string; name: string; password: string; currency?: string }) {
  const email = normalizeEmail(input.email);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) throw new AccountError("An account with this email already exists.");

  const passwordHash = await hashPassword(input.password);
  const grant = await getSignupGrantCents(db);
  const [user] = await db
    .insert(users)
    .values({ email, name: input.name.trim(), passwordHash, lastLoginAt: new Date() })
    .returning({ id: users.id });
  const currency = input.currency ?? "USD";
  const granted = await createWallet(db, user.id, grant, currency);
  await logActivity(db, { userId: user.id, action: "auth.registered", detail: { grantCents: granted, currency } });
  return user.id;
}

export async function authenticate(db: Db, email: string, password: string): Promise<string | null> {
  const [user] = await db
    .select({ id: users.id, passwordHash: users.passwordHash, disabled: users.disabled })
    .from(users)
    .where(eq(users.email, normalizeEmail(email)))
    .limit(1);
  // Verify even when the user is unknown so response timing does not reveal which emails exist.
  const ok = await verifyPassword(password, user?.passwordHash ?? "scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA==$AAAA");
  if (!user || !ok || user.disabled) return null;
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await logActivity(db, { userId: user.id, action: "auth.login" });
  return user.id;
}

/** Permanently deletes a user and everything they own (cascades). Used by the admin console. */
export async function deleteUser(db: Db, userId: string, actorId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await logActivity(tx, { actorId, userId: null, action: "admin.user_deleted", detail: { deletedUserId: userId } });
    await tx.delete(users).where(eq(users.id, userId));
  });
}

export async function setDisabled(db: Db, userId: string, actorId: string, disabled: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(users).set({ disabled }).where(eq(users.id, userId));
    await logActivity(tx, { userId, actorId, action: disabled ? "admin.user_disabled" : "admin.user_enabled" });
  });
}

export async function getUserOverview(db: Db, userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) return null;
  const [acct] = await db.select().from(accounts).where(eq(accounts.userId, userId)).limit(1);
  const [{ tradeCount, realized }] = await db
    .select({
      tradeCount: sql<number>`count(*)::int`,
      realized: sql<number>`coalesce(sum(${trades.realizedPnlCents}), 0)::float8`,
    })
    .from(trades)
    .where(eq(trades.userId, userId));
  const [{ predictionCount }] = await db
    .select({ predictionCount: sql<number>`count(*)::int` })
    .from(predictions)
    .where(eq(predictions.userId, userId));
  const [{ watchCount }] = await db
    .select({ watchCount: sql<number>`count(*)::int` })
    .from(watchlist)
    .where(eq(watchlist.userId, userId));
  const [{ positionCount }] = await db
    .select({ positionCount: sql<number>`count(*)::int` })
    .from(positions)
    .where(eq(positions.userId, userId));
  return {
    user,
    cashCents: acct?.cashCents ?? 0,
    currency: acct?.currency ?? "USD",
    tradeCount,
    realizedPnlCents: Number(realized),
    predictionCount,
    watchCount,
    positionCount,
  };
}

export async function getUserActivity(db: Db, userId: string, limit = 100) {
  return db
    .select()
    .from(activityLog)
    .where(eq(activityLog.userId, userId))
    .orderBy(sql`${activityLog.createdAt} desc`)
    .limit(limit);
}

export async function listLedgerForAdmin(db: Db, userId: string) {
  return db.select().from(cashLedger).where(eq(cashLedger.userId, userId)).orderBy(sql`${cashLedger.createdAt} desc`).limit(200);
}
