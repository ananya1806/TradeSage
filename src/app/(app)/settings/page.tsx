import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { getAccount } from "@/lib/wallet";
import { ACCOUNT_CURRENCIES } from "@/lib/market/fx";
import { formatMoney } from "@/lib/money";
import { changeCurrencyAction, changePasswordAction, resetAccountAction, updateProfileAction } from "@/actions/misc";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Select } from "@/components/Select";
import { PageHeader } from "@/components/ui";
import { Download, KeyRound, RotateCcw, UserRound, Wallet } from "lucide-react";

export const metadata = { title: "Settings" };

const CURRENCY_NAMES: Record<string, string> = {
  USD: "US dollar", INR: "Indian rupee", EUR: "Euro", GBP: "British pound", JPY: "Japanese yen", CNY: "Chinese yuan",
  HKD: "Hong Kong dollar", CAD: "Canadian dollar", AUD: "Australian dollar", CHF: "Swiss franc", SGD: "Singapore dollar", KRW: "South Korean won",
};

function SectionHeader({ icon: Icon, title, body }: { icon: React.ComponentType<{ className?: string }>; title: string; body?: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-brand"><Icon className="size-4" /></span>
      <div>
        <h2 className="font-semibold leading-tight">{title}</h2>
        {body && <p className="mt-1 text-sm leading-relaxed text-muted">{body}</p>}
      </div>
    </div>
  );
}

export default async function SettingsPage() {
  const user = await requireUser();
  const account = await getAccount(await getDb(), user.id);
  return (
    <div className="space-y-5">
      <PageHeader title="Settings" subtitle={`Signed in as ${user.email}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card card-pad space-y-4">
          <SectionHeader icon={UserRound} title="Profile" body="This is the name other traders see on the leaderboard (first name and last initial)." />
          <ActionForm action={updateProfileAction} className="space-y-3">
            <label className="block text-xs font-medium text-muted">Display name<input name="name" defaultValue={user.name} required minLength={2} maxLength={60} className="input mt-1.5" /></label>
            <Submit className="btn-primary">Save name</Submit>
          </ActionForm>
        </section>

        <section className="card card-pad space-y-4">
          <SectionHeader icon={KeyRound} title="Password" body="Use at least 10 characters. You stay logged in on this device." />
          <ActionForm action={changePasswordAction} resetOnSuccess className="space-y-3">
            <label className="block text-xs font-medium text-muted">Current password<input name="current" type="password" autoComplete="current-password" required className="input mt-1.5" /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-muted">New password<input name="next" type="password" autoComplete="new-password" required minLength={10} className="input mt-1.5" /></label>
              <label className="block text-xs font-medium text-muted">Repeat new password<input name="confirm" type="password" autoComplete="new-password" required minLength={10} className="input mt-1.5" /></label>
            </div>
            <Submit className="btn-ghost">Update password</Submit>
          </ActionForm>
        </section>

        <section className="card card-pad space-y-4">
          <SectionHeader icon={Wallet} title="Account currency" body={`Your cash and profit and loss are kept in ${account.currency} (${formatMoney(account.cashCents, account.currency)} cash). Foreign trades convert at the live rate. To switch, close all positions and cancel open orders first; your cash converts at the live rate and your P&L baseline resets.`} />
          <ActionForm action={changeCurrencyAction} className="space-y-3">
            <div>
              <span className="mb-1.5 block text-xs font-medium text-muted">Currency</span>
              <Select name="currency" label="Account currency" defaultValue={account.currency} options={ACCOUNT_CURRENCIES.map((c) => ({ value: c, label: c, hint: CURRENCY_NAMES[c] }))} />
            </div>
            <Submit className="btn-ghost">Convert account</Submit>
          </ActionForm>
        </section>

        <section className="card card-pad space-y-4">
          <SectionHeader icon={Download} title="Export your data" body="Download everything you have done as a CSV file. It opens in Excel, Numbers and Google Sheets." />
          <div className="flex flex-col gap-2 sm:flex-row">
            <a href="/api/export/trades" download className="btn-ghost flex-1"><Download className="size-4" aria-hidden /> Trades (CSV)</a>
            <a href="/api/export/ledger" download className="btn-ghost flex-1"><Download className="size-4" aria-hidden /> Cash ledger (CSV)</a>
          </div>
        </section>
      </div>

      <section className="card card-pad space-y-4 border-loss/30">
        <SectionHeader icon={RotateCcw} title="Reset account" body="Start again as a brand-new trader. This deletes all your trades, positions, orders, price alerts, predictions and scenario scores, and restores your starting virtual cash. Your profile, currency, watchlist and saved indicators are kept. This cannot be undone." />
        <ActionForm action={resetAccountAction} resetOnSuccess className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block flex-1 text-xs font-medium text-muted">Type <span className="font-mono text-loss">RESET</span> to confirm<input name="confirm" autoComplete="off" required placeholder="RESET" className="input mt-1.5 font-mono" /></label>
          <Submit className="btn rounded-xl bg-loss text-white hover:brightness-110">Reset my account</Submit>
        </ActionForm>
      </section>
    </div>
  );
}
