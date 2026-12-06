import Link from "next/link";
import { MARKETS, instrumentsFor, type MarketId } from "@/lib/market";
import { PageHeader } from "@/components/ui";
import { QuoteTable } from "@/components/live/QuoteTable";
import { Heatmap, Movers } from "@/components/live/Heatmap";
import { LiveChange, LivePrice } from "@/components/live/LivePrice";

export const metadata = { title: "Markets" };

export default async function Markets({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const m = (await searchParams).m;
  const market = MARKETS.find((x) => x.id === m) ?? MARKETS[0];
  const items = instrumentsFor(market.id as MarketId);
  return (
    <div className="space-y-6">
      <PageHeader title="Markets" subtitle="Live prices across 13 regions and asset classes. Tap any symbol to chart and trade it." />
      <nav className="-mx-3 flex gap-1 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0" aria-label="Regions">
        {MARKETS.map((x) => (
          <Link prefetch={false} key={x.id} href={`/markets?m=${x.id}`} aria-current={x.id === market.id ? "page" : undefined} className={`shrink-0 cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${x.id === market.id ? "bg-ink text-bg" : "bg-surface-2/60 text-muted hover:text-ink"}`}>
            {x.short}
          </Link>
        ))}
      </nav>

      {market.indices.length > 0 && (
        <section aria-labelledby="ix" className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
          <h2 id="ix" className="sr-only">Indices</h2>
          {market.indices.map((ix) => (
            <Link prefetch={false} key={ix.symbol} href={`/stocks/${encodeURIComponent(ix.symbol)}`} className="card card-pad cursor-pointer transition-colors hover:border-line-strong">
              <p className="text-xs font-medium text-muted">{ix.name}</p>
              <p className="mt-1 text-lg font-semibold"><LivePrice symbol={ix.symbol} currency={false} /></p>
              <LiveChange symbol={ix.symbol} className="text-sm" />
            </Link>
          ))}
        </section>
      )}

      <Movers rows={items} />

      <section className="card card-pad" aria-labelledby="hm">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="hm" className="font-semibold">Heatmap · {market.label}</h2>
          <span className="text-xs text-muted">Colour = today&apos;s change</span>
        </div>
        <Heatmap rows={items} />
      </section>

      <section aria-labelledby="all">
        <h2 id="all" className="mb-3 font-semibold">All {market.label} instruments</h2>
        <QuoteTable rows={items.map((i) => ({ symbol: i.symbol, name: i.name, sub: i.sector }))} />
      </section>
    </div>
  );
}
