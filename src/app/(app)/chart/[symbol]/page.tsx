import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { ArrowLeft, Sparkles } from "lucide-react";
import { getDb } from "@/db";
import { customIndicators, orders, positions, trades } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getCandles, normalizeSymbol } from "@/lib/market";
import { getQuoteOr404 } from "@/lib/market/server";
import { allowsFractional, isTradable } from "@/lib/market/catalog";
import { getFxRate } from "@/lib/market/fx";
import { getAccount } from "@/lib/wallet";
import { toLive } from "@/lib/liveTypes";
import { ProChart } from "@/components/chart/ProChart";
import { OrderTicket } from "@/components/OrderTicket";
import { ChartWorkspace } from "@/components/chart/ChartWorkspace";
import { LiveChange, LivePrice } from "@/components/live/LivePrice";

export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }) {
  return { title: `${normalizeSymbol((await params).symbol) ?? "Chart"} chart` };
}

/** Full-width "supercharts" workspace with a collapsible order ticket. */
export default async function ChartPage({ params }: { params: Promise<{ symbol: string }> }) {
  const symbol = normalizeSymbol((await params).symbol);
  if (!symbol) notFound();
  const user = await requireUser();
  const db = await getDb();
  const quote = await getQuoteOr404(symbol);
  const [today, account, held, open, myTrades, custom] = await Promise.all([
    getCandles(symbol, "5m", "1D"),
    getAccount(db, user.id),
    db.select().from(positions).where(and(eq(positions.userId, user.id), eq(positions.symbol, symbol))).limit(1),
    db.select().from(orders).where(and(eq(orders.userId, user.id), eq(orders.symbol, symbol), eq(orders.status, "open"))),
    db.select().from(trades).where(and(eq(trades.userId, user.id), eq(trades.symbol, symbol))).orderBy(desc(trades.createdAt)).limit(200),
    db.select().from(customIndicators).where(eq(customIndicators.userId, user.id)),
  ]);
  const fx = await getFxRate(quote.currency, account.currency);
  const live = toLive(quote);
  const pos = held[0];
  return (
    <ChartWorkspace
      header={
        <>
          <Link prefetch={false} href={`/stocks/${encodeURIComponent(symbol)}`} className="cursor-pointer rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Back to overview"><ArrowLeft className="size-4" aria-hidden /></Link>
          <h1 className="font-semibold">{symbol}</h1>
          <span className="hidden truncate text-sm text-muted sm:inline">{quote.name}</span>
          <LivePrice symbol={symbol} initial={live} className="ml-auto font-semibold" />
          <LiveChange symbol={symbol} initial={live} className="text-sm" />
          <Link prefetch={false} href={`/analyze/${encodeURIComponent(symbol)}`} className="hidden items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-brand hover:bg-surface-2 md:inline-flex"><Sparkles className="size-3.5" aria-hidden /> Analyze</Link>
        </>
      }
      chart={
        <ProChart
          symbol={symbol}
          currency={quote.currency}
          initialTf="5m" initialRange="1D"
          initialCandles={today.candles}
          initialQuote={live}
          height="fill"
          customIndicators={custom}
          markers={myTrades.map((t) => ({ time: Math.floor(t.createdAt.getTime() / 1000), side: t.side, quantity: t.quantity, price: t.price }))}
          priceLines={[...(pos ? [{ price: pos.costNative / pos.quantity, title: "Avg", color: "#94a3b8" }] : []), ...open.map((o) => ({ price: o.triggerPrice, title: o.type.toUpperCase(), color: o.side === "buy" ? "#22c55e" : "#f43f5e" }))]}
        />
      }
      ticket={<OrderTicket symbol={symbol} initial={live} currency={quote.currency} accountCurrency={account.currency} fxRate={fx.rate} cashCents={account.cashCents} held={pos?.quantity ?? 0} fractional={allowsFractional(quote.type)} tradable={isTradable(quote.type)} />}
    />
  );
}
