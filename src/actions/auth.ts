"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { clearSessionCookie, isLoginRateLimited, recordLoginAttempt, setSessionCookie, getCurrentUser } from "@/lib/auth";
import { AccountError, confirmEmail, normalizeEmail, registerUser, resendVerification, signIn } from "@/lib/users";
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

/** Remembers which address is waiting for its code, so the verify page can fill it in (never put in the URL). */
const VERIFY_COOKIE = "ts_verify_email";

async function rememberEmailToVerify(email: string) {
  (await cookies()).set(VERIFY_COOKIE, email, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 });
}

export async function registerAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = registerSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details." };
  const db = await getDb();
  try {
    await registerUser(db, parsed.data);
  } catch (e) {
    if (e instanceof AccountError) return { error: e.message };
    console.error("register failed", e);
    return { error: "Could not create your account. Please try again." };
  }
  // Cognito has emailed a verification code; the account opens after it is confirmed.
  await rememberEmailToVerify(parsed.data.email);
  redirect("/verify");
}

const verifySchema = z.object({
  email: z.email("Enter a valid email address.").max(254).transform((e) => e.trim().toLowerCase()),
  code: z.string().trim().regex(/^\d{4,8}$/, "Enter the code from the email."),
});

export async function verifyAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = verifySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the code." };
  try {
    await confirmEmail(parsed.data.email, parsed.data.code);
  } catch (e) {
    if (e instanceof AccountError) return { error: e.message };
    console.error("verify failed", e);
    return { error: "Could not verify right now. Please try again." };
  }
  (await cookies()).delete(VERIFY_COOKIE);
  redirect("/login?verified=1");
}

export async function resendCodeAction(_: FormState, formData: FormData): Promise<FormState> {
  const email = z.email().max(254).safeParse(String(formData.get("email") ?? "").trim().toLowerCase());
  if (!email.success) return { error: "Enter the email address you signed up with." };
  try {
    await resendVerification(email.data);
  } catch (e) {
    if (e instanceof AccountError) return { error: e.message };
    console.error("resend failed", e);
    return { error: "Could not send a new code right now." };
  }
  await rememberEmailToVerify(email.data);
  return { ok: "If that address is waiting for verification, a new code is on its way." };
}

export async function loginAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Enter your email and password." };
  const db = await getDb();
  const key = await clientKey(parsed.data.email);
  if (await isLoginRateLimited(db, key)) {
    return { error: "Too many attempts. Please wait 15 minutes and try again." };
  }
  const result = await signIn(db, parsed.data.email, parsed.data.password);
  if (!result.ok) {
    if (result.reason === "NOT_CONFIRMED") {
      await rememberEmailToVerify(parsed.data.email);
      redirect("/verify");
    }
    if (result.reason === "TOO_MANY") return { error: "Too many attempts. Please wait a few minutes and try again." };
    await recordLoginAttempt(db, key);
    return { error: result.reason === "DISABLED" ? "This account is disabled." : "Incorrect email or password." };
  }
  await setSessionCookie(result.userId);
  redirect("/dashboard");
}

export async function logoutAction(): Promise<void> {
  const user = await getCurrentUser();
  if (user) await logActivity(await getDb(), { userId: user.id, action: "auth.logout" });
  await clearSessionCookie();
  redirect("/");
}
