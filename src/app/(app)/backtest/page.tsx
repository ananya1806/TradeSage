import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { customIndicators } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { Backtester } from "@/components/lab/Backtester";

export const metadata = { title: "Backtest" };

export default async function BacktestPage() {
  const user = await requireUser();
  const scripts = await (await getDb()).select({ id: customIndicators.id, name: customIndicators.name, formula: customIndicators.formula }).from(customIndicators).where(eq(customIndicators.userId, user.id)).orderBy(desc(customIndicators.createdAt));
  return (
    <div className="space-y-4">
      <PageHeader title="Strategy backtester" subtitle="Test moving-average, RSI, MACD, Bollinger and breakout rules, or your own script, against real history and compare with buy and hold." />
      <Backtester scripts={scripts} />
    </div>
  );
}
