import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { orders, predictions, trades } from "@/db/schema";
import { getPortfolioSummary } from "@/lib/portfolio";
import { getUserActivity, getUserOverview, listLedgerForAdmin } from "@/lib/users";
import { getPredictionStats } from "@/lib/predictions";
import { requireAdmin } from "@/lib/auth";
import { formatMoney, formatPct, formatPrice, formatQty, formatSignedMoney } from "@/lib/money";
import { formatDateTime, tone } from "@/lib/ui";
import { adjustCreditsAction, deleteUserAction, refillAction, toggleDisabledAction } from "@/actions/admin";
import { ActionForm, Submit } from "@/components/ActionForm";
import { PageHeader, Stat } from "@/components/ui";

export const metadata = { title: "Manage user" };

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const db = await getDb();
  const overview = await getUserOverview(db, id.data);
  if (!overview) notFound();
  const { user } = overview;

  const [s, tradeRows, orderRows, ledger, preds, predStats, activity] = await Promise.all([
    getPortfolioSummary(db, user.id),
    db.select().from(trades).where(eq(trades.userId, user.id)).orderBy(desc(trades.createdAt)).limit(50),
    db.select().from(orders).where(eq(orders.userId, user.id)).orderBy(desc(orders.createdAt)).limit(30),
    listLedgerForAdmin(db, user.id),
    db.select().from(predictions).where(eq(predictions.userId, user.id)).orderBy(desc(predictions.createdAt)).limit(30),
    getPredictionStats(db, user.id),
    getUserActivity(db, user.id, 80),
  ]);
  const cur = s.currency;
  const self = admin.id === user.id;

  return (
    <div className="space-y-6">
      <Link prefetch={false} href="/admin" className="text-sm text-muted hover:text-ink">← All users</Link>
      <PageHeader title={user.name} subtitle={`${user.email} · ${cur} account · joined ${formatDateTime(user.createdAt)} · ${user.disabled ? "disabled" : "active"}`} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Account value" value={formatMoney(s.equityCents, cur)} sub={`${formatSignedMoney(s.totalPnlCents, cur)} (${formatPct(s.totalReturnPct)})`} subValue={s.totalPnlCents} />
        <Stat label="Cash" value={formatMoney(s.cashCents, cur)} />
        <Stat label="Realised" value={formatSignedMoney(s.realizedPnlCents, cur)} sub={`${formatSignedMoney(s.unrealizedPnlCents, cur)} unrealised`} subValue={s.realizedPnlCents} />
        <Stat label="Activity" value={`${overview.tradeCount} trades`} sub={`AI hit rate ${predStats.accuracyPct == null ? "–" : predStats.accuracyPct.toFixed(0) + "%"}`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card card-pad">
          <h2 className="font-semibold">Add or remove credits</h2>
          <p className="mt-1 text-sm text-muted">Enter any currency. It converts into the user&apos;s {cur} account at the live rate, or at a rate you type ({cur} per 1 unit).</p>
          <ActionForm action={adjustCreditsAction} resetOnSuccess className="mt-3 space-y-3">
            <input type="hidden" name="userId" value={user.id} />
            <div className="grid grid-cols-2 gap-3">
              <select name="mode" className="select" aria-label="Credit or debit"><option value="credit">Add</option><option value="debit">Remove</option></select>
              <input name="amount" inputMode="decimal" placeholder="Amount" required className="input" aria-label="Amount" />
              <input name="currency" defaultValue={cur} required maxLength={3} className="input uppercase" aria-label="Currency code" />
              <input name="rate" inputMode="decimal" placeholder="Live rate" className="input" aria-label="Manual rate (optional)" />
            </div>
            <input name="note" placeholder="Note (optional)" maxLength={200} className="input" aria-label="Note" />
            <Submit>Apply</Submit>
          </ActionForm>
        </section>
        <div className="space-y-4">
          <section className="card card-pad">
            <h2 className="font-semibold">Refill to exact balance ({cur})</h2>
            <ActionForm action={refillAction} className="mt-3 flex gap-3">
              <input type="hidden" name="userId" value={user.id} />
              <input name="target" inputMode="decimal" defaultValue={(s.netDepositsCents / 100).toFixed(2)} className="input" aria-label={`Target balance in ${cur}`} />
              <Submit className="btn-primary w-auto">Set</Submit>
            </ActionForm>
          </section>
          {!self && (
            <section className="card card-pad">
              <h2 className="font-semibold">Account</h2>
              <ActionForm action={toggleDisabledAction} className="mt-3">
                <input type="hidden" name="userId" value={user.id} />
                <input type="hidden" name="disabled" value={String(!user.disabled)} />
                <Submit className="btn-ghost w-full">{user.disabled ? "Enable account" : "Disable account (blocks sign-in)"}</Submit>
              </ActionForm>
              <ActionForm action={deleteUserAction} className="mt-4 flex gap-3">
                <input type="hidden" name="userId" value={user.id} />
                <input name="confirm" placeholder="Type DELETE" className="input" aria-label="Type DELETE to confirm" autoComplete="off" />
                <Submit className="btn-sell w-auto">Delete</Submit>
              </ActionForm>
            </section>
          )}
        </div>
      </div>

      <Table title="Holdings" head={["Symbol", "Qty", "Avg", "Last", `Value (${cur})`, "P&L"]} empty="No open positions" rows={s.holdings.map((h) => [h.symbol, formatQty(h.quantity), formatPrice(h.avgPrice, h.currency), formatPrice(h.price, h.currency), formatMoney(h.marketValueCents, cur), <span key="p" className={tone(h.unrealizedPnlCents)}>{formatSignedMoney(h.unrealizedPnlCents, cur)}</span>])} />
      <Table title="Recent trades" head={["When", "Side", "Symbol", "Qty", "Price", "Realised"]} empty="No trades" rows={tradeRows.map((t) => [formatDateTime(t.createdAt), <span key="s" className={t.side === "buy" ? "text-gain" : "text-loss"}>{t.side.toUpperCase()}</span>, t.symbol, formatQty(t.quantity), formatPrice(t.price, t.currency), t.side === "sell" ? <span key="r" className={tone(t.realizedPnlCents)}>{formatSignedMoney(t.realizedPnlCents, cur)}</span> : "–"])} />
      <Table title="Orders" head={["Placed", "Order", "Symbol", "Qty", "Trigger", "Status"]} empty="No orders" rows={orderRows.map((o) => [formatDateTime(o.createdAt), `${o.type} ${o.side}`, o.symbol, formatQty(o.quantity), formatPrice(o.triggerPrice, o.currency), o.status])} />
      <Table title="Credit ledger" head={["When", "Type", "Detail", "Change", "Balance"]} empty="No entries" rows={ledger.map((l) => [formatDateTime(l.createdAt), l.kind.replace(/_/g, " "), [l.note, l.originalCurrency && l.originalAmountCents != null ? formatMoney(l.originalAmountCents, l.originalCurrency) : null].filter(Boolean).join(" · ") || "–", <span key="c" className={tone(l.amountCents)}>{formatSignedMoney(l.amountCents, l.currency)}</span>, formatMoney(l.balanceAfterCents, l.currency)])} />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card card-pad">
          <h2 className="mb-3 font-semibold">Predictions</h2>
          <ul className="divide-y divide-line text-sm">
            {preds.length === 0 && <li className="py-2 text-muted">None yet</li>}
            {preds.map((p) => <li key={p.id} className="flex justify-between gap-3 py-2"><span><strong>{p.symbol}</strong> {p.direction} · {Math.round(p.confidence * 100)}%</span><span className="text-muted">{p.outcome ?? "pending"}</span></li>)}
          </ul>
        </section>
        <section className="card card-pad">
          <h2 className="mb-3 font-semibold">Activity log</h2>
          <ul className="max-h-96 divide-y divide-line overflow-y-auto text-sm">
            {activity.map((a) => <li key={a.id} className="flex justify-between gap-3 py-2"><span className="font-mono text-xs">{a.action}</span><span className="text-muted">{formatDateTime(a.createdAt)}</span></li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Table({ title, head, rows, empty }: { title: string; head: string[]; rows: React.ReactNode[][]; empty: string }) {
  return (
    <section>
      <h2 className="mb-3 font-semibold">{title}</h2>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px]">
          <thead className="border-b border-line"><tr>{head.map((h, i) => <th key={h} className={`th ${i >= 3 ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 && <tr><td colSpan={head.length} className="td text-center text-muted">{empty}</td></tr>}
            {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`td ${j >= 3 ? "num text-right" : ""}`}>{c}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
    </section>
  );
}
