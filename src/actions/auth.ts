"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { clearSessionCookie, isLoginRateLimited, recordLoginAttempt, setSessionCookie, getCurrentUser } from "@/lib/auth";
import { AccountError, authenticate, normalizeEmail, registerUser } from "@/lib/users";
import { logActivity } from "@/lib/activity";
import { ACCOUNT_CURRENCIES } from "@/lib/market/fx";
import type { FormState } from "./types";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(60),
  currency: z.enum(ACCOUNT_CURRENCIES).default("USD"),
  email: z.email("Enter a valid email address.").max(254).transform((e) => e.trim().toLowerCase()),
  password: z.string().min(10, "Use at least 10 characters.").max(128),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(128),
});

async function clientKey(email: string): Promise<string> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  return `${ip}|${normalizeEmail(email)}`;
}

export async function registerAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = registerSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details." };
  const db = await getDb();
  try {
    const id = await registerUser(db, parsed.data);
    await setSessionCookie(id);
  } catch (e) {
    if (e instanceof AccountError) return { error: e.message };
    console.error("register failed", e);
    return { error: "Could not create your account. Please try again." };
  }
  redirect("/dashboard");
}

export async function loginAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Enter your email and password." };
  const db = await getDb();
  const key = await clientKey(parsed.data.email);
  if (await isLoginRateLimited(db, key)) {
    return { error: "Too many attempts. Please wait 15 minutes and try again." };
  }
  const userId = await authenticate(db, parsed.data.email, parsed.data.password);
  if (!userId) {
    await recordLoginAttempt(db, key);
    return { error: "Incorrect email or password." };
  }
  await setSessionCookie(userId);
  redirect("/dashboard");
}

export async function logoutAction(): Promise<void> {
  const user = await getCurrentUser();
  if (user) await logActivity(await getDb(), { userId: user.id, action: "auth.logout" });
  await clearSessionCookie();
  redirect("/");
}
