import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { watchlist } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getPortfolioSeries, getPortfolioSummary } from "@/lib/portfolio";
import { listOrders, matchOrdersForUser } from "@/lib/orders";
import { getPredictionStats } from "@/lib/predictions";
import { formatMoney, formatPct, formatPrice, formatQty, formatSignedMoney } from "@/lib/money";
import { tone } from "@/lib/ui";
import { EquityChart } from "@/components/EquityChart";
import { Donut } from "@/components/Chart";
import { Disclaimer, PageHeader, Stat } from "@/components/ui";
import { LiveChange, LivePrice } from "@/components/live/LivePrice";
import { LiveAccountStats, LiveHoldingsTable } from "@/components/live/LivePortfolio";
import { cancelOrderAction } from "@/actions/trade";

export const metadata = { title: "Dashboard" };

const GLOBAL = [
  { s: "^GSPC", n: "S&P 500" }, { s: "^IXIC", n: "Nasdaq" }, { s: "^NSEI", n: "Nifty 50" }, { s: "000001.SS", n: "Shanghai" },
  { s: "^HSI", n: "Hang Seng" }, { s: "^N225", n: "Nikkei 225" }, { s: "^FTSE", n: "FTSE 100" }, { s: "^GDAXI", n: "DAX" }, { s: "BTC-USD", n: "Bitcoin" },
];

export default async function Dashboard() {
  const user = await requireUser();
  const db = await getDb();
  await matchOrdersForUser(db, user.id);
  const [s, series, open, watch, stats] = await Promise.all([
    getPortfolioSummary(db, user.id),
    getPortfolioSeries(db, user.id, 180),
    listOrders(db, user.id, "open", 6),
    db.select().from(watchlist).where(eq(watchlist.userId, user.id)).orderBy(desc(watchlist.createdAt)).limit(8),
    getPredictionStats(db, user.id),
  ]);
  const cur = s.currency;
  const base = { currency: cur, cashCents: s.cashCents, netDepositsCents: s.netDepositsCents, realizedPnlCents: s.realizedPnlCents, holdings: s.holdings };

  return (
    <div className="space-y-5">
      <PageHeader title={`Good to see you, ${user.name.split(" ")[0]}`} subtitle={`Account in ${cur} · ${s.holdings.length} positions · ${open.length} working orders`} action={<Link prefetch={false} href="/markets" className="btn-primary">Find a trade</Link>} />

      <LiveAccountStats variant="dashboard" base={base} />

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card card-pad flex flex-col lg:col-span-2" aria-labelledby="perf">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="perf" className="font-semibold">Account value · 6 months</h2>
            <Link prefetch={false} href="/portfolio" className="text-sm text-brand hover:underline">Portfolio</Link>
          </div>
          <div className="min-h-[240px] flex-1"><EquityChart points={series} currency={cur} height="fill" /></div>
        </section>
        <section className="card card-pad" aria-labelledby="gm">
          <h2 id="gm" className="mb-2 font-semibold">Global markets</h2>
          <ul className="divide-y divide-line">
            {GLOBAL.map((g) => (
              <li key={g.s}>
                <Link prefetch={false} href={`/stocks/${encodeURIComponent(g.s)}`} className="flex cursor-pointer items-center justify-between gap-3 py-2 text-sm hover:text-brand">
                  <span className="text-muted">{g.n}</span>
                  <span className="flex items-center gap-3"><LivePrice symbol={g.s} currency={false} /><LiveChange symbol={g.s} className="w-16 text-right" /></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card overflow-hidden lg:col-span-2" aria-labelledby="hold">
          <div className="flex items-center justify-between p-4 pb-2">
            <h2 id="hold" className="font-semibold">Top holdings</h2>
            <Link prefetch={false} href="/portfolio" className="text-sm text-brand hover:underline">View all</Link>
          </div>
          {s.holdings.length === 0 ? (
            <p className="px-4 pb-5 text-sm text-muted">No positions yet. Search any stock, crypto or currency above to place your first trade.</p>
          ) : (
            <LiveHoldingsTable base={base} limit={6} compact />
          )}
        </section>
        <section className="card card-pad" aria-labelledby="alloc">
          <h2 id="alloc" className="mb-3 font-semibold">Allocation by market</h2>
          <Donut slices={s.byMarket} />
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card card-pad" aria-labelledby="ord">
          <div className="mb-2 flex items-center justify-between"><h2 id="ord" className="font-semibold">Working orders</h2><Link prefetch={false} href="/orders" className="text-sm text-brand hover:underline">All orders</Link></div>
          {open.length === 0 ? <p className="text-sm text-muted">No limit or stop orders working.</p> : (
            <ul className="divide-y divide-line text-sm">
              {open.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-2 py-2">
                  <span><span className={o.side === "buy" ? "text-gain" : "text-loss"}>{o.side.toUpperCase()}</span> {formatQty(o.quantity)} {o.symbol} <span className="text-muted">{o.type === "market" ? "at next open" : `${o.type} @ ${formatPrice(o.triggerPrice, o.currency)}`}</span></span>
                  <form action={cancelOrderAction}><input type="hidden" name="id" value={o.id} /><button className="cursor-pointer text-xs text-muted hover:text-loss">Cancel</button></form>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card card-pad" aria-labelledby="wl">
          <div className="mb-2 flex items-center justify-between"><h2 id="wl" className="font-semibold">Watchlist</h2><Link prefetch={false} href="/watchlist" className="text-sm text-brand hover:underline">Manage</Link></div>
          {watch.length === 0 ? <p className="text-sm text-muted">Tap Watch on any symbol to follow it here.</p> : (
            <ul className="divide-y divide-line text-sm">
              {watch.map((w) => (
                <li key={w.symbol}>
                  <Link prefetch={false} href={`/stocks/${encodeURIComponent(w.symbol)}`} className="flex cursor-pointer items-center justify-between py-2 hover:text-brand">
                    <span className="font-medium">{w.symbol}</span>
                    <span className="flex gap-3"><LivePrice symbol={w.symbol} /><LiveChange symbol={w.symbol} className="w-16 text-right" /></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card card-pad">
          <h2 className="font-semibold">AI prediction accuracy</h2>
          <p className="num mt-2 text-3xl font-semibold">{stats.accuracyPct == null ? "–" : `${stats.accuracyPct.toFixed(0)}%`}</p>
          <p className="text-sm text-muted">{stats.resolved} of {stats.total} of your predictions resolved. Every call is scored against what actually happened.</p>
          <Link prefetch={false} href="/predictions" className="btn-ghost btn-sm mt-3">Open AI insights</Link>
        </section>
      </div>
      <Disclaimer />
    </div>
  );
}
