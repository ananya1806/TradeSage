import Link from "next/link";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { getDb } from "@/db";
import { cashLedger, trades } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getLedger } from "@/lib/wallet";
import { formatMoney, formatPrice, formatQty, formatSignedMoney } from "@/lib/money";
import { formatDateTime, tone } from "@/lib/ui";
import { Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "History" };

const KIND_LABEL: Record<string, string> = {
  signup_grant: "Welcome credits", admin_grant: "Credits added", admin_refill: "Balance refill", admin_debit: "Credits removed",
  trade_buy: "Buy", trade_sell: "Sell", currency_grant: "Currency grant", fx_conversion: "Currency conversion",
};

export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  const tab = (await searchParams).tab === "cash" ? "cash" : "trades";
  const db = await getDb();
  const [tradeRows, ledger, tradeCurrencies] = await Promise.all([
    tab === "trades" ? db.select().from(trades).where(eq(trades.userId, user.id)).orderBy(desc(trades.createdAt)).limit(500) : Promise.resolve([]),
    tab === "cash" ? getLedger(db, user.id, 500) : Promise.resolve([]),
    tab === "trades"
      ? db.select({ tradeId: cashLedger.tradeId, currency: cashLedger.currency }).from(cashLedger).where(and(eq(cashLedger.userId, user.id), isNotNull(cashLedger.tradeId)))
      : Promise.resolve([]),
  ]);
  // Totals are in the account currency at the time of each trade.
  const curOf = new Map(tradeCurrencies.map((r) => [r.tradeId, r.currency]));
  return (
    <div className="space-y-5">
      <PageHeader title="History" subtitle="Every execution and every change to your virtual cash, permanently recorded." />
      <div className="inline-flex rounded-xl border border-line bg-surface-2/60 p-1" role="tablist">
        {[["trades", "Trades"], ["cash", "Cash ledger"]].map(([v, l]) => (
          <Link prefetch={false} key={v} href={`/history?tab=${v}`} role="tab" aria-selected={tab === v} className={`cursor-pointer rounded-lg px-4 py-1.5 text-sm font-semibold ${tab === v ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>{l}</Link>
        ))}
      </div>
      {tab === "trades" ? (
        tradeRows.length === 0 ? <Empty title="No trades yet" body="Your executions will be listed here." /> : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[860px]">
              <thead className="border-b border-line"><tr><th className="th">When</th><th className="th">Side</th><th className="th">Symbol</th><th className="th">Type</th><th className="th text-right">Qty</th><th className="th text-right">Price</th><th className="th text-right">FX</th><th className="th text-right">Total</th><th className="th text-right">Realised P&amp;L</th></tr></thead>
              <tbody className="divide-y divide-line">
                {tradeRows.map((t) => (
                  <tr key={t.id}>
                    <td className="td text-muted">{formatDateTime(t.createdAt)}</td>
                    <td className={`td font-semibold uppercase ${t.side === "buy" ? "text-gain" : "text-loss"}`}>{t.side}</td>
                    <td className="td"><Link prefetch={false} href={`/stocks/${encodeURIComponent(t.symbol)}`} className="font-semibold hover:text-brand">{t.symbol}</Link></td>
                    <td className="td capitalize text-muted">{t.orderType}</td>
                    <td className="td num text-right">{formatQty(t.quantity)}</td>
                    <td className="td num text-right">{formatPrice(t.price, t.currency)}</td>
                    <td className="td num text-right text-muted">{t.fxRate === 1 ? "–" : t.fxRate.toPrecision(5)}</td>
                    <td className="td num text-right">{formatMoney(t.totalCents, curOf.get(t.id) ?? "USD")}</td>
                    <td className={`td num text-right ${tone(t.realizedPnlCents)}`}>{t.side === "sell" ? formatSignedMoney(t.realizedPnlCents, curOf.get(t.id) ?? "USD") : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead className="border-b border-line"><tr><th className="th">When</th><th className="th">Type</th><th className="th">Detail</th><th className="th text-right">Change</th><th className="th text-right">Balance</th></tr></thead>
            <tbody className="divide-y divide-line">
              {ledger.map((l) => (
                <tr key={l.id}>
                  <td className="td text-muted">{formatDateTime(l.createdAt)}</td>
                  <td className="td">{KIND_LABEL[l.kind] ?? l.kind}</td>
                  <td className="td max-w-[320px] truncate text-muted">{[l.note, l.originalCurrency && l.originalAmountCents != null ? `${formatMoney(l.originalAmountCents, l.originalCurrency)} original` : null].filter(Boolean).join(" · ")}</td>
                  <td className={`td num text-right ${tone(l.amountCents)}`}>{formatSignedMoney(l.amountCents, l.currency)}</td>
                  <td className="td num text-right">{formatMoney(l.balanceAfterCents, l.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
