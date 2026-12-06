import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/db";
import { trades } from "@/db/schema";
import { listOrders, matchOrdersForUser } from "@/lib/orders";
import { formatPrice, formatQty } from "@/lib/money";
import { formatDateTime } from "@/lib/ui";
import { cancelOrderAction } from "@/actions/trade";
import { Empty, PageHeader } from "@/components/ui";
import { LivePrice } from "@/components/live/LivePrice";

export const metadata = { title: "Orders" };

const STATUS: Record<string, string> = { filled: "text-gain", cancelled: "text-muted", rejected: "text-loss", open: "text-brand", filling: "text-amber-300" };

export default async function OrdersPage() {
  const user = await requireUser();
  const db = await getDb();
  await matchOrdersForUser(db, user.id);
  const [open, closed, executed] = await Promise.all([
    listOrders(db, user.id, "open"),
    listOrders(db, user.id, "closed"),
    // Instant market orders never become "orders", so their fills are listed here too.
    db.select().from(trades).where(and(eq(trades.userId, user.id), eq(trades.orderType, "market"))).orderBy(desc(trades.createdAt)).limit(100),
  ]);
  const queued = new Set(closed.map((o) => o.tradeId).filter(Boolean));
  const history = [
    ...closed.map((o) => ({ id: `o${o.id}`, at: o.closedAt ?? o.createdAt, symbol: o.symbol, label: `${o.type} ${o.side}`, qty: o.quantity, price: o.triggerPrice, currency: o.currency, status: o.status, note: o.reason ?? "" })),
    ...executed.filter((t) => !queued.has(t.id)).map((t) => ({ id: `t${t.id}`, at: t.createdAt, symbol: t.symbol, label: `market ${t.side}`, qty: t.quantity, price: t.price, currency: t.currency, status: "filled", note: t.realizedPnlCents ? `Realised ${(t.realizedPnlCents / 100).toFixed(2)}` : "" })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 150);
  return (
    <div className="space-y-6">
      <PageHeader title="Orders" subtitle="Working orders wait here until they fill. Everything you have executed is listed under History." />
      <section aria-labelledby="w">
        <h2 id="w" className="mb-3 font-semibold">Working ({open.length})</h2>
        {open.length === 0 ? (
          <Empty title="No working orders" body="Choose Limit or Stop on any order ticket, or protect a position with a stop-loss and take-profit." action={<Link prefetch={false} href="/markets" className="btn-primary btn-sm mt-2">Browse markets</Link>} />
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead className="border-b border-line"><tr><th className="th">Placed</th><th className="th">Symbol</th><th className="th">Side</th><th className="th">Type</th><th className="th text-right">Qty</th><th className="th text-right">Trigger</th><th className="th text-right">Last</th><th className="th" /></tr></thead>
              <tbody className="divide-y divide-line">
                {open.map((o) => (
                  <tr key={o.id}>
                    <td className="td text-muted">{formatDateTime(o.createdAt)}</td>
                    <td className="td"><Link prefetch={false} href={`/stocks/${encodeURIComponent(o.symbol)}`} className="font-semibold hover:text-brand">{o.symbol}</Link></td>
                    <td className={`td font-semibold uppercase ${o.side === "buy" ? "text-gain" : "text-loss"}`}>{o.side}</td>
                    <td className="td capitalize">{o.type === "market" ? "Market · at open" : o.type}{o.ocoGroup ? <span className="ml-1.5 rounded bg-surface-2 px-1.5 text-[10px] text-muted">OCO</span> : null}</td>
                    <td className="td num text-right">{formatQty(o.quantity)}</td>
                    <td className="td num text-right">{o.type === "market" ? "Open price" : formatPrice(o.triggerPrice, o.currency)}</td>
                    <td className="td text-right"><LivePrice symbol={o.symbol} /></td>
                    <td className="td text-right"><form action={cancelOrderAction}><input type="hidden" name="id" value={o.id} /><button className="btn-ghost btn-sm">Cancel</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-labelledby="h">
        <h2 id="h" className="mb-3 font-semibold">History</h2>
        {history.length === 0 ? <p className="text-sm text-muted">Executed, cancelled and rejected orders appear here.</p> : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead className="border-b border-line"><tr><th className="th">Time</th><th className="th">Symbol</th><th className="th">Order</th><th className="th text-right">Qty</th><th className="th text-right">Price</th><th className="th">Status</th><th className="th">Note</th></tr></thead>
              <tbody className="divide-y divide-line">
                {history.map((o) => (
                  <tr key={o.id}>
                    <td className="td text-muted">{formatDateTime(o.at)}</td>
                    <td className="td font-semibold"><Link prefetch={false} href={`/stocks/${encodeURIComponent(o.symbol)}`} className="hover:text-brand">{o.symbol}</Link></td>
                    <td className="td capitalize">{o.label}</td>
                    <td className="td num text-right">{formatQty(o.qty)}</td>
                    <td className="td num text-right">{formatPrice(o.price, o.currency)}</td>
                    <td className={`td font-medium capitalize ${STATUS[o.status]}`}>{o.status}</td>
                    <td className="td max-w-[260px] truncate text-muted">{o.note}</td>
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
