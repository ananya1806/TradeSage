import Link from "next/link";
import { MARKETS } from "@/lib/market";
import { PageHeader } from "@/components/ui";
import { Ideas } from "@/components/lab/Ideas";
import { InsightsTabs } from "@/components/InsightsTabs";

export const metadata = { title: "Insights" };

export default async function IdeasPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const m = (await searchParams).m;
  const markets = MARKETS.filter((x) => x.id !== "FX");
  const market = markets.find((x) => x.id === m) ?? markets[0];
  return (
    <div className="space-y-5">
      <InsightsTabs active="ideas" />
      <PageHeader title="Market ideas" subtitle="Every instrument in a market scored on trend, momentum and oscillators, then ranked. Use them as a starting point for your own research." />
      <nav className="-mx-3 flex gap-1 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0" aria-label="Markets">
        {markets.map((x) => (
          <Link prefetch={false} key={x.id} href={`/ideas?m=${x.id}`} aria-current={x.id === market.id ? "page" : undefined} className={`shrink-0 cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${x.id === market.id ? "bg-ink text-bg" : "bg-surface-2/60 text-muted hover:text-ink"}`}>{x.short}</Link>
        ))}
      </nav>
      <Ideas market={market.id} />
    </div>
  );
}
