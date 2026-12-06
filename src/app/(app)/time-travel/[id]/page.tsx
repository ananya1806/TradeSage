import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { getDb } from "@/db";
import { scenarioResults, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { findScenario } from "@/lib/scenarios";
import { formatPct } from "@/lib/money";
import { TimeTravelGame } from "@/components/lab/TimeTravelGame";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: findScenario((await params).id)?.title ?? "Scenario" };
}

export default async function ScenarioPage({ params }: { params: Promise<{ id: string }> }) {
  const s = findScenario((await params).id);
  if (!s) notFound();
  const user = await requireUser();
  const rows = await (await getDb())
    .select({ userId: scenarioResults.userId, name: users.name, returnPct: scenarioResults.returnPct, trades: scenarioResults.trades })
    .from(scenarioResults)
    .innerJoin(users, eq(users.id, scenarioResults.userId))
    .where(eq(scenarioResults.scenario, s.id))
    .orderBy(desc(scenarioResults.returnPct))
    .limit(100);
  const seen = new Set<string>();
  const board = rows.filter((r) => (seen.has(r.userId) ? false : (seen.add(r.userId), true))).slice(0, 10);
  const short = (n: string) => { const p = n.trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0]; };
  return (
    <div className="space-y-4">
      <Link prefetch={false} href="/time-travel" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" aria-hidden /> All scenarios</Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{s.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{s.period} · start with {s.startingCash.toLocaleString("en-US")} {s.currency}. {s.blurb}</p>
      </div>
      <TimeTravelGame scenario={s} />
      <section className="card card-pad">
        <h2 className="mb-2 font-semibold">Scenario leaderboard</h2>
        {board.length === 0 ? <p className="text-sm text-muted">Be the first to finish this scenario.</p> : (
          <ol className="divide-y divide-line text-sm">
            {board.map((r, i) => (
              <li key={r.userId} className={`flex items-center justify-between py-2 ${r.userId === user.id ? "text-brand" : ""}`}>
                <span><span className="num mr-3 text-faint">{i + 1}</span>{short(r.name)}</span>
                <span className={`num ${r.returnPct >= 0 ? "text-gain" : "text-loss"}`}>{formatPct(r.returnPct)} <span className="text-xs text-faint">· {r.trades} trades</span></span>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-2 text-xs text-faint">Scores are recomputed on the server from your trades and real historical prices.</p>
      </section>
    </div>
  );
}
