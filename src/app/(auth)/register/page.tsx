import Link from "next/link";
import { registerAction } from "@/actions/auth";
import { ActionForm, Submit } from "@/components/ActionForm";
import { PasswordInput } from "@/components/PasswordInput";
import { ACCOUNT_CURRENCIES } from "@/lib/market/fx";

export const metadata = { title: "Sign up" };

export default function RegisterPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">Create your account</h1>
      <p className="mb-5 mt-1 text-sm text-muted">Practise with virtual cash on real markets. Free, no card.</p>
      <ActionForm action={registerAction}>
        <div>
          <label htmlFor="name" className="label">Name</label>
          <input id="name" name="name" autoComplete="name" required minLength={2} maxLength={60} className="input mt-1.5" />
        </div>
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required className="input mt-1.5" />
        </div>
        <div>
          <label htmlFor="currency" className="label">Account currency</label>
          <select id="currency" name="currency" defaultValue="USD" className="select mt-1.5">
            {ACCOUNT_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <p className="mt-1.5 text-xs text-faint">Your virtual cash and P&amp;L are kept in this currency. You can trade every market from any currency.</p>
        </div>
        <div>
          <label htmlFor="password" className="label">Password</label>
          <PasswordInput id="password" name="password" autoComplete="new-password" required minLength={10} maxLength={128} className="input" aria-describedby="pw" />
          <p id="pw" className="mt-1.5 text-xs text-faint">At least 10 characters.</p>
        </div>
        <Submit>Create account</Submit>
      </ActionForm>
      <p className="mt-5 text-center text-sm text-muted">
        Already registered? <Link href="/login" className="text-brand hover:underline">Log in</Link>
      </p>
    </>
  );
}
