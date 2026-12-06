import Link from "next/link";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { getLeaderboard } from "@/lib/leaderboard";
import { formatPct } from "@/lib/money";
import { tone } from "@/lib/ui";
import { Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Leaderboard" };

export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<{ sort?: string; window?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const week = sp.window === "week";
  const sort = week || sp.sort === "return" ? "return" : "sharpe";
  const all = (await getLeaderboard(await getDb())).filter((r) => r.trades > 0 && (!week || r.weekReturnPct != null));
  const ret = (r: (typeof all)[number]) => (week ? (r.weekReturnPct ?? 0) : r.returnPct);
  // Risk-adjusted by default: Sharpe first (traders without enough history go last), then return.
  const rows = sort === "return" ? [...all].sort((a, b) => ret(b) - ret(a)) : [...all].sort((a, b) => (b.sharpe ?? -Infinity) - (a.sharpe ?? -Infinity) || b.returnPct - a.returnPct);
  const me = rows.findIndex((r) => r.userId === user.id);
  return (
    <div className="space-y-5">
      <PageHeader title="Leaderboard" subtitle={`Risk-adjusted by default, so a lucky all-in bet doesn't win. Updated every 5 minutes.${me >= 0 ? ` You're #${me + 1}.` : ""}`} />
      <div className="flex flex-wrap gap-3">
        <div className="inline-flex rounded-xl border border-line bg-surface-2/60 p-1" role="tablist" aria-label="Time window">
          {[["all", "All time"], ["week", "This week"]].map(([v, l]) => (
            <Link prefetch={false} key={v} href={v === "week" ? "/leaderboard?window=week" : `/leaderboard?sort=${sort}`} role="tab" aria-selected={(v === "week") === week} className={`cursor-pointer rounded-lg px-4 py-1.5 text-sm font-semibold ${(v === "week") === week ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>{l}</Link>
          ))}
        </div>
        {!week && (
          <div className="inline-flex rounded-xl border border-line bg-surface-2/60 p-1" role="tablist" aria-label="Ranking">
            {[["sharpe", "Sharpe ratio"], ["return", "Total return"]].map(([v, l]) => (
              <Link prefetch={false} key={v} href={`/leaderboard?sort=${v}`} role="tab" aria-selected={sort === v} className={`cursor-pointer rounded-lg px-4 py-1.5 text-sm font-semibold ${sort === v ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>{l}</Link>
            ))}
          </div>
        )}
      </div>
      {rows.length === 0 ? <Empty title="No ranked traders yet" body="Place a trade to appear on the board." /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[480px]">
            <thead className="border-b border-line"><tr><th className="th w-16">Rank</th><th className="th">Trader</th><th className="th text-right">Sharpe</th><th className="th text-right">{week ? "Week return" : "Return"}</th><th className="th text-right">Max DD</th><th className="th text-right">Trades</th><th className="th text-right">Positions</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.slice(0, 100).map((r, i) => (
                <tr key={r.userId} className={r.userId === user.id ? "bg-brand/5" : ""}>
                  <td className="td num font-semibold text-muted">{i + 1}</td>
                  <td className="td font-medium">{r.name}{r.userId === user.id && <span className="ml-2 text-xs text-brand">you</span>}</td>
                  <td className="td num text-right font-semibold">{r.sharpe == null ? <span className="text-faint">–</span> : r.sharpe.toFixed(2)}</td>
                  <td className={`td num text-right font-semibold ${tone(ret(r))}`}>{formatPct(ret(r))}</td>
                  <td className="td num text-right text-muted">{r.maxDrawdownPct == null ? "–" : `${r.maxDrawdownPct.toFixed(1)}%`}</td>
                  <td className="td num text-right text-muted">{r.trades}</td>
                  <td className="td num text-right text-muted">{r.positions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
