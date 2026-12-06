import Link from "next/link";
import { eq, max, sql } from "drizzle-orm";
import { History } from "lucide-react";
import { getDb } from "@/db";
import { scenarioResults } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { SCENARIOS } from "@/lib/scenarios";
import { formatPct } from "@/lib/money";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Market Time-Travel" };

export default async function TimeTravelPage() {
  const user = await requireUser();
  const db = await getDb();
  const [mine, best] = await Promise.all([
    db.select({ scenario: scenarioResults.scenario, best: max(scenarioResults.returnPct) }).from(scenarioResults).where(eq(scenarioResults.userId, user.id)).groupBy(scenarioResults.scenario),
    db.select({ scenario: scenarioResults.scenario, best: max(scenarioResults.returnPct), players: sql<number>`count(distinct ${scenarioResults.userId})::int` }).from(scenarioResults).groupBy(scenarioResults.scenario),
  ]);
  const myBest = new Map(mine.map((m) => [m.scenario, m.best]));
  const top = new Map(best.map((b) => [b.scenario, b]));
  return (
    <div className="space-y-5">
      <PageHeader title="Market Time-Travel" subtitle="Relive real market crises and rallies one trading day at a time, with the same instruments people actually had. No peeking ahead." />
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {SCENARIOS.map((s) => {
          const t = top.get(s.id);
          return (
            <li key={s.id} className="card card-pad flex flex-col">
              <div className="flex items-center gap-2 text-xs text-muted"><History className="size-4 text-brand" aria-hidden /> {s.period} · {s.currency}</div>
              <h2 className="mt-2 text-lg font-semibold">{s.title}</h2>
              <p className="mt-1 flex-1 text-sm leading-relaxed text-muted">{s.blurb}</p>
              <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
                <div><dt className="label">Your best</dt><dd className="num mt-0.5">{myBest.has(s.id) ? formatPct(myBest.get(s.id)!) : "–"}</dd></div>
                <div><dt className="label">Top score</dt><dd className="num mt-0.5">{t?.best != null ? `${formatPct(t.best)} · ${t.players} players` : "–"}</dd></div>
              </dl>
              <Link prefetch={false} href={`/time-travel/${s.id}`} className="btn-primary mt-4 w-full">Play</Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
