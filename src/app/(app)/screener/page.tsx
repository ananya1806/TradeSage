import { INSTRUMENTS, MARKETS } from "@/lib/market";
import { PageHeader } from "@/components/ui";
import { Screener } from "@/components/live/Screener";

export const metadata = { title: "Screener" };

export default function ScreenerPage() {
  const rows = INSTRUMENTS.map((i) => ({ symbol: i.symbol, name: i.name, sub: MARKETS.find((m) => m.id === i.market)?.short, market: i.market, sector: i.sector, type: i.type }));
  return (
    <div className="space-y-4">
      <PageHeader title="Screener" subtitle="Featured leaders from every sector, plus ETFs, forex, crypto and commodities. Search to find any listed company worldwide." />
      <Screener rows={rows} initial={{}} markets={MARKETS.map((m) => ({ id: m.id, label: m.label }))} />
    </div>
  );
}
