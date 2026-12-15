import Link from "next/link";
import { loginAction } from "@/actions/auth";
import { ActionForm, Submit } from "@/components/ActionForm";
import { PasswordInput } from "@/components/PasswordInput";

export const metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ verified?: string }> }) {
  const verified = (await searchParams).verified === "1";
  return (
    <>
      <h1 className="text-xl font-semibold">Welcome back</h1>
      <p className="mb-5 mt-1 text-sm text-muted">Log in to continue trading.</p>
      {verified && (
        <p role="status" className="mb-4 rounded-lg border border-gain/30 bg-gain/10 px-3 py-2 text-sm text-gain">
          Email verified. Log in to open your account.
        </p>
      )}
      <ActionForm action={loginAction}>
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required className="input mt-1.5" />
        </div>
        <div>
          <label htmlFor="password" className="label">Password</label>
          <PasswordInput id="password" name="password" autoComplete="current-password" required className="input" />
        </div>
        <Submit>Log in</Submit>
      </ActionForm>
      <p className="mt-5 text-center text-sm text-muted">
        New here? <Link href="/register" className="text-brand hover:underline">Sign up free</Link>
      </p>
    </>
  );
}
