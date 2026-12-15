import type { Db } from "@/db";
import { countQuery, deleteItem, deletePartition, getItem, nowIso, putTx, queryAll, row, transact, updateItem } from "@/db/dynamo";
import type { ActivityRow, LedgerRow, UserItem, UserRow } from "@/db/rows";
import { createWallet, getLedger, getSignupGrantCents } from "./wallet";
import { logActivity } from "./activity";
import { getIdentity, IdentityError, type IdentityProvider } from "./identity";
import type { CognitoIdentity } from "./cognito";
import { getFxRate, isAccountCurrency, type FxFn } from "./market/fx";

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
 * Creates the user item and records the email address in one transaction. The id is the user's
 * Cognito `sub`. Cognito keeps email addresses unique; the `emails` table maps an address to an id.
 */
export async function createUserItem(
  db: Db,
  input: { id: string; email: string; name: string; role?: UserRow["role"]; tier?: UserRow["tier"]; pendingCurrency?: string },
): Promise<string> {
  const email = normalizeEmail(input.email);
  const now = nowIso();
  try {
    await transact(db, [
      putTx(db, "emails", { email, userId: input.id }, "attribute_not_exists(userId)"),
      putTx(
        db,
        "users",
        {
          id: input.id,
          email,
          name: input.name.trim(),
          role: input.role ?? "user",
          tier: input.tier ?? "free",
          disabled: false,
          createdAt: now,
          lastLoginAt: null,
          // The currency chosen at sign-up; the wallet is opened in it at the first sign-in.
          pendingCurrency: input.pendingCurrency ?? "USD",
        },
        "attribute_not_exists(id)",
      ),
    ]);
  } catch (e) {
    if ((e as Error).name === "TransactionCanceledException") throw new AccountError("An account with this email already exists.");
    throw e;
  }
  return input.id;
}

export async function findUserIdByEmail(db: Db, email: string): Promise<string | null> {
  const item = await getItem<{ userId: string }>(db, "emails", { email: normalizeEmail(email) });
  return item?.userId ?? null;
}

export async function getUser(db: Db, userId: string): Promise<UserRow | null> {
  const item = await getItem<UserItem>(db, "users", { id: userId }, true);
  return item ? row<UserRow>(item) : null;
}

export async function updateUser(db: Db, userId: string, set: Partial<Pick<UserRow, "name" | "role" | "tier" | "disabled">> & { lastLoginAt?: string }): Promise<void> {
  await updateItem(db, "users", { id: userId }, { set, condition: "attribute_exists(#id)", names: { "#id": "id" } });
}

const asAccountError = (e: unknown): never => {
  if (e instanceof IdentityError) throw new AccountError(e.message);
  throw e;
};

/**
 * Sign-up: Cognito stores the password and emails a verification code. The user item is created
 * now (no wallet yet); the welcome credits are granted at the first sign-in after verification.
 */
export async function registerUser(db: Db, input: { email: string; name: string; password: string; currency?: string }, idp: IdentityProvider = getIdentity()): Promise<string> {
  const email = normalizeEmail(input.email);
  const id = await idp.signUp(email, input.password, input.name.trim()).catch(asAccountError);
  const currency = input.currency && isAccountCurrency(input.currency) ? input.currency : "USD";
  await createUserItem(db, { id, email, name: input.name, pendingCurrency: currency });
  await logActivity(db, { userId: id, action: "auth.registered", detail: { currency } });
  return id;
}

export async function confirmEmail(email: string, code: string, idp: IdentityProvider = getIdentity()): Promise<void> {
  await idp.confirmSignUp(normalizeEmail(email), code.trim()).catch(asAccountError);
}

export async function resendVerification(email: string, idp: IdentityProvider = getIdentity()): Promise<void> {
  await idp.resendCode(normalizeEmail(email)).catch(asAccountError);
}

export type SignInResult = { ok: true; userId: string } | { ok: false; reason: "BAD_CREDENTIALS" | "NOT_CONFIRMED" | "DISABLED" | "TOO_MANY" };

/** Checks the password with Cognito, verifies the returned ID token, then opens the app session's user. */
export async function signIn(db: Db, email: string, password: string, idp: IdentityProvider = getIdentity(), fxFn: FxFn = getFxRate): Promise<SignInResult> {
  let identity: CognitoIdentity | null;
  try {
    const tokens = await idp.signIn(normalizeEmail(email), password);
    identity = await idp.verifyIdToken(tokens.idToken);
  } catch (e) {
    if (e instanceof IdentityError && (e.code === "BAD_CREDENTIALS" || e.code === "NOT_CONFIRMED" || e.code === "DISABLED" || e.code === "TOO_MANY")) return { ok: false, reason: e.code };
    throw e;
  }
  if (!identity) return { ok: false, reason: "BAD_CREDENTIALS" };
  const userId = await completeSignIn(db, identity, fxFn);
  return userId ? { ok: true, userId } : { ok: false, reason: "DISABLED" };
}

/**
 * Runs after Cognito has proved who the user is: creates the user item if it is missing (for
 * example a user added in the Cognito console), opens the wallet with the welcome credits on the
 * first sign-in, and copies the `admin` group into the app's role. Returns null for disabled users.
 */
export async function completeSignIn(db: Db, identity: CognitoIdentity, fxFn: FxFn = getFxRate): Promise<string | null> {
  let user = await getItem<UserItem & { pendingCurrency?: string }>(db, "users", { id: identity.sub }, true);
  if (!user) {
    const email = identity.email ?? `${identity.sub}@unknown`;
    await createUserItem(db, { id: identity.sub, email, name: email.split("@")[0] });
    user = await getItem<UserItem & { pendingCurrency?: string }>(db, "users", { id: identity.sub }, true);
  }
  if (!user || user.disabled) return null;
  if (user.cashCents === undefined) {
    const currency = user.pendingCurrency ?? "USD";
    try {
      const granted = await createWallet(db, user.id, await getSignupGrantCents(db), currency, fxFn);
      await logActivity(db, { userId: user.id, action: "account.opened", detail: { grantCents: granted, currency } });
    } catch (e) {
      // Two first sign-ins at once: the other one opened the wallet already.
      if ((e as Error).name !== "TransactionCanceledException") throw e;
    }
  }
  const role: UserRow["role"] = identity.isAdmin ? "admin" : "user";
  await updateUser(db, user.id, { lastLoginAt: nowIso(), ...(user.role !== role ? { role } : {}) });
  await logActivity(db, { userId: user.id, action: "auth.login" });
  return user.id;
}

/** Changes the password in Cognito. The current password is checked by signing in with it. */
export async function changePassword(email: string, current: string, next: string, idp: IdentityProvider = getIdentity()): Promise<void> {
  let accessToken: string;
  try {
    ({ accessToken } = await idp.signIn(normalizeEmail(email), current));
  } catch (e) {
    if (e instanceof IdentityError && e.code === "BAD_CREDENTIALS") throw new AccountError("Your current password is not correct.");
    return asAccountError(e);
  }
  await idp.changePassword(accessToken, current, next).catch(asAccountError);
}

/** Permanently deletes a user and everything they own, including the Cognito login. */
export async function deleteUser(db: Db, userId: string, actorId: string, idp: IdentityProvider = getIdentity()): Promise<void> {
  const user = await getItem<UserItem>(db, "users", { id: userId }, true);
  await idp.deleteUser(userId);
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

/** Disables or re-enables both the Cognito login and the app account. */
export async function setDisabled(db: Db, userId: string, actorId: string, disabled: boolean, idp: IdentityProvider = getIdentity()): Promise<void> {
  await idp.setDisabled(userId, disabled);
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
