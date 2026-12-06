import Link from "next/link";
import { Code2, FlaskConical, History } from "lucide-react";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Lab" };

const TOOLS = [
  { href: "/time-travel", icon: History, title: "Market Time-Travel", body: "Trade the COVID crash, the 2008 crisis, the dot-com bust and more, one day at a time. Scored against the index on a leaderboard." },
  { href: "/backtest", icon: FlaskConical, title: "Strategy backtester", body: "Run moving-average, RSI, MACD, Bollinger and breakout rules, or your own script, over years of history. Compare with buy and hold." },
  { href: "/stocks/SPY", icon: Code2, title: "Custom indicators", body: "Write TradeSage Script formulas in the Indicators panel of any chart. Saved scripts also power the backtester." },
];

export default function LabPage() {
  return (
    <div className="space-y-5">
      <PageHeader title="Lab" subtitle="Practise decisions without waiting for the market: replay history and test ideas before risking even virtual money." />
      <ul className="grid gap-4 md:grid-cols-3">
        {TOOLS.map((t) => (
          <li key={t.href}>
            <Link prefetch={false} href={t.href} className="card card-pad flex h-full cursor-pointer flex-col transition-colors hover:border-line-strong">
              <t.icon className="size-6 text-brand" aria-hidden />
              <h2 className="mt-3 font-semibold">{t.title}</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">{t.body}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
