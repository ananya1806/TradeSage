import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { and, desc, eq } from "drizzle-orm";
import { BellPlus, Maximize2, Sparkles } from "lucide-react";
import { getDb } from "@/db";
import { customIndicators, orders, positions, trades, watchlist } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getCandles, normalizeSymbol } from "@/lib/market";
import { getQuoteOr404 } from "@/lib/market/server";
import { allowsFractional, inferMarket, isTradable, MARKETS } from "@/lib/market/catalog";
import { getFxRate } from "@/lib/market/fx";
import { getHeadlines } from "@/lib/news";
import { technicalSummary } from "@/lib/technicals";
import { getAccount } from "@/lib/wallet";
import { toLive } from "@/lib/liveTypes";
import { formatMoney, formatNumber, formatPrice, formatQty, formatSignedMoney, formatVolume } from "@/lib/money";
import { timeAgo, tone } from "@/lib/ui";
import { ProChart } from "@/components/chart/ProChart";
import { OrderTicket } from "@/components/OrderTicket";
import { TechnicalsPanel } from "@/components/TechnicalsPanel";
import { ValuationBadge } from "@/components/ValuationBadge";
import { CompanyLogo } from "@/components/CompanyLogo";
import { CompanyTabs } from "@/components/CompanyTabs";
import { ForecastCard } from "@/components/forecast/ForecastCard";
import { ForecastChip } from "@/components/forecast/ForecastChip";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Disclaimer } from "@/components/ui";
import { LiveChange, LivePrice, MarketState } from "@/components/live/LivePrice";
import { LivePositionPnl } from "@/components/live/LivePortfolio";
import { bracketAction, cancelOrderAction } from "@/actions/trade";
import { createAlertAction, toggleWatchAction } from "@/actions/misc";

export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }) {
  return { title: normalizeSymbol((await params).symbol) ?? "Symbol" };
}

export default async function SymbolPage({ params }: { params: Promise<{ symbol: string }> }) {
  const symbol = normalizeSymbol((await params).symbol);
  if (!symbol) notFound();
  const user = await requireUser();
  const db = await getDb();

  const quote = await getQuoteOr404(symbol);
  const [today, daily, account, held, watched, openOrders, myTrades, custom] = await Promise.all([
    getCandles(symbol, "5m", "1D"),
    getCandles(symbol, "1D"),
    getAccount(db, user.id),
    db.select().from(positions).where(and(eq(positions.userId, user.id), eq(positions.symbol, symbol))).limit(1),
    db.select().from(watchlist).where(and(eq(watchlist.userId, user.id), eq(watchlist.symbol, symbol))).limit(1),
    db.select().from(orders).where(and(eq(orders.userId, user.id), eq(orders.symbol, symbol), eq(orders.status, "open"))).orderBy(desc(orders.createdAt)),
    db.select().from(trades).where(and(eq(trades.userId, user.id), eq(trades.symbol, symbol))).orderBy(desc(trades.createdAt)).limit(100),
    db.select().from(customIndicators).where(eq(customIndicators.userId, user.id)).orderBy(desc(customIndicators.createdAt)),
  ]);
  const fx = await getFxRate(quote.currency, account.currency);
  const pos = held[0];
  const live = toLive(quote);
  const tech = technicalSummary(daily.candles);
  const market = MARKETS.find((m) => m.id === inferMarket(symbol));
  const enc = encodeURIComponent(symbol);
  const priceLines = [
    ...(pos ? [{ price: pos.costNative / pos.quantity, title: "Avg", color: "#94a3b8" }] : []),
    ...openOrders.map((o) => ({ price: o.triggerPrice, title: `${o.type === "limit" ? "LMT" : "STP"} ${o.side === "buy" ? "B" : "S"}`, color: o.side === "buy" ? "#22c55e" : "#f43f5e" })),
  ];
  const markers = myTrades.map((t) => ({ time: Math.floor(t.createdAt.getTime() / 1000), side: t.side, quantity: t.quantity, price: t.price }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-start gap-4">
          <CompanyLogo symbol={symbol} name={quote.name} size={52} className="mt-1" />
          <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{symbol}</h1>
            <span className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-muted">{quote.type === "EQUITY" ? "Stock" : quote.type}</span>
            <MarketState symbol={symbol} initial={live} />
          </div>
          <p className="mt-0.5 truncate text-sm text-muted">{quote.name} · {quote.exchange || market?.label} · {quote.currency}</p>
          <div className="mt-2 flex items-baseline gap-3">
            <LivePrice symbol={symbol} initial={live} className="text-3xl font-semibold tracking-tight sm:text-4xl" />
            <LiveChange symbol={symbol} initial={live} absolute className="text-base font-medium" />
          </div>
          <div className="mt-2"><Suspense fallback={null}><ValuationBadge symbol={symbol} price={quote.price} currency={quote.currency} /></Suspense></div>
          <div className="mt-2"><ForecastChip symbol={symbol} currency={quote.currency} horizon="2w" /></div>
          </div>
        </div>
        <div className="flex gap-2">
          <form action={toggleWatchAction}>
            <input type="hidden" name="symbol" value={symbol} />
            <button className="btn-ghost btn-sm" aria-pressed={watched.length > 0}>{watched.length > 0 ? "Watching" : "Watch"}</button>
          </form>
          <Link prefetch={false} href={`/alerts?symbol=${enc}`} className="btn-ghost btn-sm"><BellPlus className="size-4" aria-hidden /> Alert</Link>
          <Link prefetch={false} href={`/chart/${enc}`} className="btn-ghost btn-sm"><Maximize2 className="size-4" aria-hidden /> Full chart</Link>
          <Link prefetch={false} href={`/analyze/${enc}`} className="btn-primary btn-sm"><Sparkles className="size-4" aria-hidden /> Analyze with AI</Link>
        </div>
      </div>

      <CompanyTabs symbol={symbol} active="chart" />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="card flex min-h-[560px] flex-col p-2 sm:p-3" aria-label={`${symbol} chart`}><div className="min-h-0 flex-1">
          <ProChart symbol={symbol} currency={quote.currency} initialTf="5m" initialRange="1D" initialCandles={today.candles} initialQuote={live} height="fill" customIndicators={custom} markers={markers} priceLines={priceLines} fullChartHref={`/chart/${enc}`} />
        </div></section>
        <aside className="space-y-4">
          <OrderTicket symbol={symbol} initial={live} currency={quote.currency} accountCurrency={account.currency} fxRate={fx.rate} cashCents={account.cashCents} held={pos?.quantity ?? 0} fractional={allowsFractional(quote.type)} tradable={isTradable(quote.type)} />
          <ForecastCard symbol={symbol} currency={quote.currency} />
          {pos && (
            <div className="card card-pad space-y-3 text-sm">
              <p className="label">Your position</p>
              <div className="flex justify-between"><span className="text-muted">Quantity</span><span className="num">{formatQty(pos.quantity)}</span></div>
              <div className="flex justify-between"><span className="text-muted">Avg price</span><span className="num">{formatPrice(pos.costNative / pos.quantity, quote.currency)}</span></div>
              <div className="flex justify-between"><span className="text-muted">Cost</span><span className="num">{formatMoney(pos.costBasisCents, account.currency)}</span></div>
              <div className="flex justify-between"><span className="text-muted">Unrealised</span><LivePositionPnl symbol={symbol} quantity={pos.quantity} costBasisCents={pos.costBasisCents} fxRate={fx.rate} currency={account.currency} initial={live} /></div>
              <details className="rounded-xl bg-surface-2/60 p-3">
                <summary className="cursor-pointer text-sm font-medium">Protect with stop-loss / take-profit</summary>
                <ActionForm action={bracketAction} resetOnSuccess className="mt-3 space-y-2">
                  <input type="hidden" name="symbol" value={symbol} />
                  <input type="hidden" name="quantity" value={pos.quantity} />
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-muted">Stop-loss<input name="stopLoss" inputMode="decimal" placeholder={formatPrice(quote.price * 0.95)} className="input num mt-1 h-10" /></label>
                    <label className="text-xs text-muted">Take-profit<input name="takeProfit" inputMode="decimal" placeholder={formatPrice(quote.price * 1.1)} className="input num mt-1 h-10" /></label>
                  </div>
                  <Submit className="btn-ghost w-full">Place protection orders</Submit>
                </ActionForm>
              </details>
            </div>
          )}
          {openOrders.length > 0 && (
            <div className="card card-pad text-sm">
              <p className="label mb-2">Working orders</p>
              <ul className="divide-y divide-line">
                {openOrders.map((o) => (
                  <li key={o.id} className="flex items-center justify-between py-2">
                    <span><span className={o.side === "buy" ? "text-gain" : "text-loss"}>{o.side.toUpperCase()}</span> {formatQty(o.quantity)} · {o.type} {formatPrice(o.triggerPrice)}{o.ocoGroup ? " · OCO" : ""}</span>
                    <form action={cancelOrderAction}><input type="hidden" name="id" value={o.id} /><button className="cursor-pointer text-xs text-muted hover:text-loss">Cancel</button></form>
                  </li>
                ))}
              </ul>
            </div>
          )}
        <section className="card card-pad" aria-labelledby="alert">
          <h2 id="alert" className="mb-2 font-semibold">Quick price alert</h2>
          <ActionForm action={createAlertAction} resetOnSuccess className="space-y-2">
            <input type="hidden" name="symbol" value={symbol} />
            <label className="block text-xs text-muted">Notify me at ({quote.currency})<input name="price" required inputMode="decimal" placeholder={formatPrice(quote.price * 1.05)} className="input num mt-1 h-10" /></label>
            <Submit className="btn-ghost w-full">Create alert</Submit>
          </ActionForm>
          {myTrades.length > 0 && (
            <>
              <h3 className="mb-1 mt-5 text-sm font-semibold">Your trades in {symbol}</h3>
              <ul className="divide-y divide-line text-xs">
                {myTrades.slice(0, 6).map((t) => (
                  <li key={t.id} className="flex justify-between py-1.5"><span><span className={t.side === "buy" ? "text-gain" : "text-loss"}>{t.side.toUpperCase()}</span> {formatQty(t.quantity)} @ {formatPrice(t.price)}</span><span className="text-faint">{timeAgo(t.createdAt)}</span></li>
                ))}
              </ul>
            </>
          )}
        </section>
        </aside>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card card-pad" aria-labelledby="stats">
          <h2 id="stats" className="mb-3 font-semibold">Key statistics</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            {[
              ["Open", quote.open != null ? formatPrice(quote.open) : "–"],
              ["Previous close", formatPrice(quote.prevClose)],
              ["Day high", quote.dayHigh != null ? formatPrice(quote.dayHigh) : "–"],
              ["Day low", quote.dayLow != null ? formatPrice(quote.dayLow) : "–"],
              ["52-week high", quote.week52High != null ? formatPrice(quote.week52High) : "–"],
              ["52-week low", quote.week52Low != null ? formatPrice(quote.week52Low) : "–"],
              ["Volume", formatVolume(quote.volume)],
              ["Currency", quote.currency],
            ].map(([k, v]) => (
              <div key={k}><dt className="label">{k}</dt><dd className="num mt-0.5">{v}</dd></div>
            ))}
          </dl>
          {quote.week52High != null && quote.week52Low != null && quote.week52High > quote.week52Low && (
            <div className="mt-4">
              <p className="label mb-1.5">52-week range</p>
              <div className="relative h-1.5 rounded-full bg-gradient-to-r from-loss/60 via-surface-3 to-gain/60">
                <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-bg bg-ink" style={{ left: `${Math.min(100, Math.max(0, ((quote.price - quote.week52Low) / (quote.week52High - quote.week52Low)) * 100))}%` }} />
              </div>
            </div>
          )}
        </section>

        <section className="card card-pad flex flex-col" aria-labelledby="tech">
          <h2 id="tech" className="mb-3 font-semibold">Technicals · daily</h2>
          <TechnicalsPanel tech={tech} price={quote.price} />
        </section>
      </div>

      <div className="grid gap-4">
        <section className="card card-pad" aria-labelledby="news">
          <h2 id="news" className="mb-2 font-semibold">News</h2>
          <Suspense fallback={<div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-10" />)}</div>}>
            <News symbol={symbol} name={quote.name} />
          </Suspense>
        </section>
      </div>
      <Disclaimer />
    </div>
  );
}

async function News({ symbol, name }: { symbol: string; name: string }) {
  const news = await getHeadlines(symbol, name, 8);
  if (!news.length) return <p className="text-sm text-muted">No headlines available right now. We never show made-up news.</p>;
  return (
    <ul className="divide-y divide-line">
      {news.map((n) => (
        <li key={n.url} className="py-2.5">
          <a href={n.url} target="_blank" rel="noopener noreferrer" className="cursor-pointer text-sm font-medium leading-snug hover:text-brand">{n.title}</a>
          <p className="mt-0.5 text-xs text-muted">{n.source}{n.publishedAt ? ` · ${n.publishedAt.slice(0, 16)}` : ""}</p>
        </li>
      ))}
    </ul>
  );
}
