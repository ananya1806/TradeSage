import Link from "next/link";
import { cookies } from "next/headers";
import { resendCodeAction, verifyAction } from "@/actions/auth";
import { ActionForm, Submit } from "@/components/ActionForm";

export const metadata = { title: "Verify your email" };

export default async function VerifyPage() {
  const email = (await cookies()).get("ts_verify_email")?.value ?? "";
  return (
    <>
      <h1 className="text-xl font-semibold">Check your email</h1>
      <p className="mb-5 mt-1 text-sm text-muted">We sent a verification code. Enter it to open your account and receive your welcome credits.</p>
      <ActionForm action={verifyAction}>
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required defaultValue={email} className="input mt-1.5" />
        </div>
        <div>
          <label htmlFor="code" className="label">Verification code</label>
          <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{4,8}" className="input mt-1.5" />
        </div>
        <Submit>Verify</Submit>
      </ActionForm>
      <ActionForm action={resendCodeAction} className="mt-4">
        <input type="hidden" name="email" value={email} />
        <Submit className="btn-ghost">Send a new code</Submit>
      </ActionForm>
      <p className="mt-5 text-center text-sm text-muted">
        Already verified? <Link href="/login" className="text-brand hover:underline">Log in</Link>
      </p>
    </>
  );
}
