"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { assertAdmin } from "@/lib/auth";
import { adjustCredits, getAccount, refillTo, setSignupGrantCents } from "@/lib/wallet";
import { getFxRate } from "@/lib/market/fx";
import { deleteUser, setDisabled } from "@/lib/users";
import { logActivity } from "@/lib/activity";
import type { FormState } from "./types";

/** 10 trillion minor units: enough for any currency, including JPY and KRW. */
const MAX_CENTS = 1_000_000_000_000_000;

const moneyToCents = z
  .string()
  .trim()
  .regex(/^-?\d{1,12}(\.\d{1,2})?$/, "Enter an amount like 5000 or 5000.50.")
  .transform((s) => Math.round(Number(s) * 100));

async function guard<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    await assertAdmin();
    return await fn();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

export async function setSignupGrantAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = moneyToCents.safeParse(formData.get("amount"));
  if (!parsed.success || parsed.data < 0 || parsed.data > MAX_CENTS) return { error: "Enter a valid amount between 0 and 10,000,000,000." };
  const res = await guard(async () => {
    const admin = await assertAdmin();
    const db = await getDb();
    await setSignupGrantCents(db, parsed.data);
    await logActivity(db, { actorId: admin.id, action: "admin.signup_grant_changed", detail: { cents: parsed.data } });
    revalidatePath("/admin");
    return { ok: "New users will now start with this balance." } as FormState;
  });
  return res;
}

const grantSchema = z.object({
  userId: z.uuid(),
  mode: z.enum(["credit", "debit"]),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code such as USD, INR, EUR."),
  amount: moneyToCents,
  /** Optional manual rate (account currency per 1 unit). Blank = live rate. */
  rate: z.string().trim().optional(),
  note: z.string().trim().max(200).default(""),
});

export async function adjustCreditsAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = grantSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { userId, mode, currency, amount, rate, note } = parsed.data;
  if (amount <= 0) return { error: "Amount must be greater than zero." };
  return guard(async () => {
    const admin = await assertAdmin();
    const db = await getDb();
    const account = await getAccount(db, userId);
    let fx: number;
    if (rate) {
      fx = Number(rate);
      if (!Number.isFinite(fx) || fx <= 0 || fx > 1_000_000) return { error: "Rate must be a positive number." } as FormState;
    } else {
      try {
        fx = (await getFxRate(currency, account.currency)).rate;
      } catch {
        return { error: `No exchange rate for ${currency}. Enter a rate manually.` } as FormState;
      }
    }
    const sign = mode === "credit" ? 1 : -1;
    const converted = Math.round(amount * fx) * sign;
    if (Math.abs(converted) > MAX_CENTS) return { error: "Amount is too large." } as FormState;
    const res = await adjustCredits(db, { userId, actorId: admin.id, amountCents: converted, originalCurrency: currency, originalCents: amount * sign, note });
    revalidatePath(`/admin/users/${userId}`);
    return { ok: `Done. New balance: ${(res.balance / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${res.currency}` } as FormState;
  });
}

export async function refillAction(_: FormState, formData: FormData): Promise<FormState> {
  const userId = z.uuid().safeParse(formData.get("userId"));
  const target = moneyToCents.safeParse(formData.get("target"));
  if (!userId.success || !target.success || target.data < 0 || target.data > MAX_CENTS) return { error: "Enter a valid target balance." };
  return guard(async () => {
    const admin = await assertAdmin();
    await refillTo(await getDb(), { userId: userId.data, actorId: admin.id, targetCents: target.data, note: "Balance refilled by admin" });
    revalidatePath(`/admin/users/${userId.data}`);
    return { ok: "Balance set." } as FormState;
  });
}

export async function toggleDisabledAction(_: FormState, formData: FormData): Promise<FormState> {
  const userId = z.uuid().safeParse(formData.get("userId"));
  const disabled = formData.get("disabled") === "true";
  if (!userId.success) return { error: "Invalid request." };
  return guard(async () => {
    const admin = await assertAdmin();
    if (admin.id === userId.data) return { error: "You cannot disable your own account." } as FormState;
    await setDisabled(await getDb(), userId.data, admin.id, disabled);
    revalidatePath(`/admin/users/${userId.data}`);
    return { ok: disabled ? "User disabled." : "User enabled." } as FormState;
  });
}

export async function deleteUserAction(_: FormState, formData: FormData): Promise<FormState> {
  const userId = z.uuid().safeParse(formData.get("userId"));
  if (!userId.success) return { error: "Invalid request." };
  if (formData.get("confirm") !== "DELETE") return { error: 'Type DELETE to confirm.' };
  return guard(async () => {
    const admin = await assertAdmin();
    if (admin.id === userId.data) return { error: "You cannot delete your own account." } as FormState;
    await deleteUser(await getDb(), userId.data, admin.id);
    revalidatePath("/admin");
    return { ok: "User deleted." } as FormState;
  });
}
