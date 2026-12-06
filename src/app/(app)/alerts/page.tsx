import Link from "next/link";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { listAlerts, markAlertsSeen } from "@/lib/alerts";
import { normalizeSymbol } from "@/lib/market";
import { formatPrice } from "@/lib/money";
import { formatDateTime } from "@/lib/ui";
import { cancelAlertAction, createAlertAction } from "@/actions/misc";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Empty, PageHeader } from "@/components/ui";
import { LivePrice } from "@/components/live/LivePrice";

export const metadata = { title: "Price alerts" };

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ symbol?: string }> }) {
  const user = await requireUser();
  const preset = normalizeSymbol((await searchParams).symbol ?? "") ?? "";
  const db = await getDb();
  const rows = await listAlerts(db, user.id);
  await markAlertsSeen(db, user.id);
  const active = rows.filter((r) => r.status === "active");
  const fired = rows.filter((r) => r.status === "triggered");
  return (
    <div className="space-y-6">
      <PageHeader title="Price alerts" subtitle="Get notified here when a price crosses your level. Alerts are checked whenever prices refresh." />
      <ActionForm action={createAlertAction} resetOnSuccess className="card card-pad grid gap-2 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end">
        <label className="text-xs text-muted">Symbol<input name="symbol" required defaultValue={preset} maxLength={20} placeholder="AAPL" className="input mt-1 h-10" autoCapitalize="characters" /></label>
        <label className="text-xs text-muted">Price<input name="price" required inputMode="decimal" placeholder="250.00" className="input num mt-1 h-10" /></label>
        <label className="text-xs text-muted">Note (optional)<input name="note" maxLength={140} placeholder="Breakout above resistance" className="input mt-1 h-10" /></label>
        <Submit className="btn-primary h-10 sm:w-auto">Create alert</Submit>
      </ActionForm>
      <section>
        <h2 className="mb-3 font-semibold">Triggered</h2>
        {fired.length === 0 ? <p className="text-sm text-muted">Nothing has triggered yet.</p> : (
          <ul className="grid gap-2 md:grid-cols-2">
            {fired.map((a) => (
              <li key={a.id} className="card card-pad flex items-center justify-between text-sm">
                <span><Link prefetch={false} href={`/stocks/${encodeURIComponent(a.symbol)}`} className="font-semibold hover:text-brand">{a.symbol}</Link> crossed {a.condition} {formatPrice(a.price)}{a.note ? <span className="block text-xs text-muted">{a.note}</span> : null}</span>
                <span className="text-right text-xs text-muted">at {a.triggeredPrice != null ? formatPrice(a.triggeredPrice) : "–"}<span className="block">{a.triggeredAt ? formatDateTime(a.triggeredAt) : ""}</span></span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-3 font-semibold">Active ({active.length})</h2>
        {active.length === 0 ? <Empty title="No active alerts" body="Create one above, or from any symbol page." /> : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead className="border-b border-line"><tr><th className="th">Symbol</th><th className="th">Condition</th><th className="th text-right">Last</th><th className="th">Created</th><th className="th" /></tr></thead>
              <tbody className="divide-y divide-line">
                {active.map((a) => (
                  <tr key={a.id}>
                    <td className="td"><Link prefetch={false} href={`/stocks/${encodeURIComponent(a.symbol)}`} className="font-semibold hover:text-brand">{a.symbol}</Link>{a.note && <span className="block text-xs text-muted">{a.note}</span>}</td>
                    <td className="td">Crosses {a.condition} <span className="num">{formatPrice(a.price)}</span></td>
                    <td className="td text-right"><LivePrice symbol={a.symbol} /></td>
                    <td className="td text-muted">{formatDateTime(a.createdAt)}</td>
                    <td className="td text-right"><form action={cancelAlertAction}><input type="hidden" name="id" value={a.id} /><button className="btn-ghost btn-sm">Cancel</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
