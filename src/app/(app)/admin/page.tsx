import Link from "next/link";
import { getDb } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { adminCounts, listUsers, recentActivity } from "@/lib/store";
import { getSignupGrantCents } from "@/lib/wallet";
import { getPredictionStats } from "@/lib/predictions";
import { formatMoney, formatMoneyCompact } from "@/lib/money";
import { formatDateTime, timeAgo } from "@/lib/ui";
import { setSignupGrantAction } from "@/actions/admin";
import { ActionForm, Submit } from "@/components/ActionForm";
import { PageHeader, Stat } from "@/components/ui";

export const metadata = { title: "Admin" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireAdmin(); // the layout also checks, but a page must not rely on its layout alone
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const db = await getDb();
  const dayAgo = new Date(Date.now() - 86_400_000);
  const needle = q.toLowerCase();

  const [everyone, counts, grant, predStats, feed] = await Promise.all([listUsers(db), adminCounts(db, dayAgo), getSignupGrantCents(db), getPredictionStats(db, null), recentActivity(db, 15)]);
  const totals = { users: everyone.length, active: everyone.filter((u) => u.lastLoginAt && u.lastLoginAt >= dayAgo).length };
  const cashBy = new Map<string, { cash: number; n: number }>();
  for (const u of everyone) {
    if (u.currency == null) continue;
    const c = cashBy.get(u.currency) ?? { cash: 0, n: 0 };
    c.cash += u.cashCents ?? 0;
    c.n++;
    cashBy.set(u.currency, c);
  }
  const byCurrency = [...cashBy.entries()].map(([currency, c]) => ({ currency, ...c }));
  const tradeTotals = { day: counts.tradesDay, all: counts.tradesAll };
  const openOrders = { n: counts.openOrders };
  const rows = everyone
    .filter((u) => !needle || u.email.toLowerCase().includes(needle) || u.name.toLowerCase().includes(needle))
    .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime())
    .slice(0, 100)
    .map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, disabled: u.disabled, lastLoginAt: u.lastLoginAt, cash: u.cashCents, currency: u.currency }));

  return (
    <div className="space-y-6">
      <PageHeader title="Admin console" subtitle="Users, credits, currencies and platform activity" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Users" value={totals.users} sub={`${totals.active} active in 24h`} />
        <Stat label="Trades (24h)" value={tradeTotals.day} sub={`${tradeTotals.all} all time`} />
        <Stat label="Working orders" value={openOrders.n} />
        <Stat label="AI hit rate" value={predStats.accuracyPct == null ? "–" : `${predStats.accuracyPct.toFixed(0)}%`} sub={`${predStats.resolved}/${predStats.total} resolved`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card card-pad">
          <h2 className="font-semibold">Starting credits for new users</h2>
          <p className="mt-1 text-sm text-muted">Set in USD; accounts opened in other currencies receive the equivalent at the live rate. Currently {formatMoney(grant, "USD")}.</p>
          <ActionForm action={setSignupGrantAction} className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input name="amount" inputMode="decimal" defaultValue={(grant / 100).toFixed(2)} className="input sm:max-w-xs" aria-label="Signup credits in USD" />
            <Submit className="btn-primary sm:w-auto">Save</Submit>
          </ActionForm>
        </section>
        <section className="card card-pad">
          <h2 className="mb-2 font-semibold">Virtual cash by currency</h2>
          <ul className="divide-y divide-line text-sm">
            {byCurrency.map((c) => (
              <li key={c.currency} className="flex justify-between py-2"><span className="text-muted">{c.currency} · {c.n} accounts</span><span className="num">{formatMoneyCompact(Number(c.cash), c.currency)}</span></li>
            ))}
          </ul>
        </section>
      </div>

      <section aria-labelledby="users">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="users" className="font-semibold">Users</h2>
          <form action="/admin" role="search" className="flex gap-2">
            <input name="q" defaultValue={q} placeholder="Search name or email" className="input h-9 w-56" aria-label="Search users" />
            <button className="btn-ghost btn-sm">Search</button>
          </form>
        </div>
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead className="border-b border-line"><tr><th className="th">User</th><th className="th text-right">Cash</th><th className="th">Last login</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((u) => (
                <tr key={u.id} className="hover:bg-surface-2/60">
                  <td className="td"><span className="font-medium">{u.name}</span>{u.role === "admin" && <span className="ml-2 rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-brand">admin</span>}{u.disabled && <span className="ml-2 rounded bg-loss/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-loss">disabled</span>}<span className="block text-xs text-muted">{u.email}</span></td>
                  <td className="td num text-right">{formatMoney(u.cash ?? 0, u.currency ?? "USD")}</td>
                  <td className="td text-muted">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : "never"}</td>
                  <td className="td text-right"><Link prefetch={false} href={`/admin/users/${u.id}`} className="btn-ghost btn-sm">Manage</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card card-pad">
        <h2 className="mb-3 font-semibold">Recent activity</h2>
        <ul className="divide-y divide-line text-sm">
          {feed.map((a) => (
            <li key={a.id} className="flex justify-between gap-3 py-2"><span className="font-mono text-xs">{a.action}</span><span className="text-muted">{formatDateTime(a.createdAt)}</span></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
