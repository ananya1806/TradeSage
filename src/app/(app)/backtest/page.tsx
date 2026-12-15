import { getDb } from "@/db";
import { listIndicators } from "@/lib/store";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { Backtester } from "@/components/lab/Backtester";

export const metadata = { title: "Backtest" };

export default async function BacktestPage() {
  const user = await requireUser();
  const scripts = await (await listIndicators(await getDb(), user.id)).map((c) => ({ id: c.id, name: c.name, formula: c.formula }));
  return (
    <div className="space-y-4">
      <PageHeader title="Strategy backtester" subtitle="Test moving-average, RSI, MACD, Bollinger and breakout rules, or your own script, against real history and compare with buy and hold." />
      <Backtester scripts={scripts} />
    </div>
  );
}
