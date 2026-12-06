"use server";

import { revalidatePath } from "next/cache";
import { and, count, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users, watchlist } from "@/db/schema";
import { getCurrentUser, hashPassword, verifyPassword } from "@/lib/auth";
import { SymbolError, getQuote, normalizeSymbol } from "@/lib/market";
import { generatePrediction, PredictionError } from "@/lib/predictions";
import { AlertError, cancelAlert, createAlert, markAlertsSeen } from "@/lib/alerts";
import { changeAccountCurrency, resetAccount } from "@/lib/wallet";
import { LIMITS } from "@/lib/limits";
import { logActivity } from "@/lib/activity";
import type { FormState } from "./types";

export async function toggleWatchAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  const symbol = normalizeSymbol(String(formData.get("symbol") ?? ""));
  if (!symbol) return;
  const db = await getDb();
  const where = and(eq(watchlist.userId, user.id), eq(watchlist.symbol, symbol));
  const [existing] = await db.select().from(watchlist).where(where).limit(1);
  if (existing) {
    await db.delete(watchlist).where(where);
  } else {
    // Only real instruments can be watched.
    if (!(await getQuote(symbol).then(() => true, () => false))) return;
    const [{ n }] = await db.select({ n: count() }).from(watchlist).where(eq(watchlist.userId, user.id));
    if (n >= LIMITS.maxWatchlist) return;
    await db.insert(watchlist).values({ userId: user.id, symbol });
  }
  revalidatePath("/", "layout");
}

export async function addWatchAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  const symbol = normalizeSymbol(String(formData.get("symbol") ?? ""));
  if (!symbol) return { error: "Enter a valid symbol, e.g. AAPL, TCS.NS, 0700.HK, BTC-USD." };
  try {
    await getQuote(symbol);
  } catch (e) {
    if (e instanceof SymbolError) return { error: e.message };
    throw e;
  }
  const db = await getDb();
  const [{ n }] = await db.select({ n: count() }).from(watchlist).where(eq(watchlist.userId, user.id));
  if (n >= LIMITS.maxWatchlist) return { error: "Your watchlist is full." };
  await db.insert(watchlist).values({ userId: user.id, symbol }).onConflictDoNothing();
  revalidatePath("/", "layout");
  return { ok: `${symbol} added.` };
}

export async function predictAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Your session expired. Please log in again." };
  try {
    const r = await generatePrediction(await getDb(), user.id, String(formData.get("symbol") ?? ""));
    revalidatePath("/", "layout");
    return { ok: `${r.symbol}: model leans ${r.prediction.direction}.` };
  } catch (e) {
    if (e instanceof PredictionError) return { error: e.message };
    console.error("prediction failed", e);
    return { error: "Could not generate a prediction right now." };
  }
}

export async function createAlertAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  const parsed = z.object({ symbol: z.string(), price: z.coerce.number().positive("Enter a price."), note: z.string().max(140).optional() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  try {
    const a = await createAlert(await getDb(), { userId: user.id, ...parsed.data });
    revalidatePath("/", "layout");
    return { ok: `Alert set: ${a.symbol} ${a.condition} ${a.price}.` };
  } catch (e) {
    return { error: e instanceof AlertError ? e.message : "Could not create the alert." };
  }
}

export async function cancelAlertAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!user || !id.success) return;
  await cancelAlert(await getDb(), user.id, id.data);
  revalidatePath("/", "layout");
}

export async function markAlertsSeenAction(): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  await markAlertsSeen(await getDb(), user.id);
  revalidatePath("/", "layout");
}

export async function changeCurrencyAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  try {
    await changeAccountCurrency(await getDb(), user.id, String(formData.get("currency") ?? ""));
    revalidatePath("/", "layout");
    return { ok: "Account currency updated." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not change currency." };
  }
}

export async function updateProfileAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  const name = z.string().trim().min(2, "Name is too short.").max(60).safeParse(formData.get("name"));
  if (!name.success) return { error: name.error.issues[0]?.message };
  const db = await getDb();
  await db.update(users).set({ name: name.data }).where(eq(users.id, user.id));
  await logActivity(db, { userId: user.id, action: "account.profile_updated" });
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

export async function changePasswordAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  const parsed = z
    .object({ current: z.string().min(1, "Enter your current password.").max(128), next: z.string().min(10, "Use at least 10 characters.").max(128), confirm: z.string() })
    .safeParse({ current: formData.get("current"), next: formData.get("next"), confirm: formData.get("confirm") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  if (parsed.data.next !== parsed.data.confirm) return { error: "The new passwords do not match." };
  const db = await getDb();
  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id)).limit(1);
  if (!row || !(await verifyPassword(parsed.data.current, row.hash))) return { error: "Your current password is not correct." };
  await db.update(users).set({ passwordHash: await hashPassword(parsed.data.next) }).where(eq(users.id, user.id));
  await logActivity(db, { userId: user.id, actorId: user.id, action: "account.password_changed" });
  return { ok: "Password updated." };
}

export async function resetAccountAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  if (String(formData.get("confirm") ?? "").trim() !== "RESET") return { error: "Type RESET in capitals to confirm." };
  try {
    await resetAccount(await getDb(), user.id);
    revalidatePath("/", "layout");
    return { ok: "Your account was reset. You are back to a fresh start with new welcome credits." };
  } catch {
    return { error: "Could not reset the account. Nothing was changed; please try again." };
  }
}
