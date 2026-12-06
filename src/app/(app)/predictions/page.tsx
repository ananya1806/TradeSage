import Link from "next/link";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { getPredictionStats, listPredictions, resolveDuePredictions } from "@/lib/predictions";
import { formatPrice } from "@/lib/money";
import { formatDateTime } from "@/lib/ui";
import { LIMITS } from "@/lib/limits";
import { predictAction } from "@/actions/misc";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Disclaimer, Empty, PageHeader, Stat } from "@/components/ui";
import { InsightsTabs } from "@/components/InsightsTabs";

export const metadata = { title: "AI predictions" };

export default async function PredictionsPage() {
  const user = await requireUser();
  const db = await getDb();
  await resolveDuePredictions(db);
  const [rows, stats] = await Promise.all([listPredictions(db, user.id, 60), getPredictionStats(db, user.id)]);
  return (
    <div className="space-y-5">
      <InsightsTabs active="predictions" />
      <PageHeader title="AI predictions" subtitle="A transparent statistical model plus AI commentary on news, scored against what actually happened." />
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Predictions" value={stats.total} />
        <Stat label="Resolved" value={stats.resolved} />
        <Stat label="Hit rate" value={stats.accuracyPct == null ? "–" : `${stats.accuracyPct.toFixed(0)}%`} />
      </div>
      <section className="card card-pad">
        <h2 className="font-semibold">New prediction</h2>
        <p className="mt-1 text-sm text-muted">Any stock, ETF, crypto, currency pair or commodity, on any market. {LIMITS.aiPredictionsPerDay} per day.</p>
        <ActionForm action={predictAction} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input name="symbol" placeholder="NVDA, RELIANCE.NS, 0700.HK, BTC-USD…" required maxLength={20} className="input sm:max-w-sm" aria-label="Symbol" autoCapitalize="characters" />
          <Submit className="btn-primary sm:w-auto">Predict</Submit>
        </ActionForm>
      </section>
      {rows.length === 0 ? (
        <Empty title="No predictions yet" body="Generate one above, or use the AI market view on any symbol page." />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map((p) => (
            <li key={p.id} className="card card-pad">
              <div className="flex items-center justify-between">
                <Link prefetch={false} href={`/stocks/${encodeURIComponent(p.symbol)}`} className="text-lg font-semibold hover:text-brand">{p.symbol}</Link>
                <span className={`rounded-md px-2 py-0.5 text-xs font-semibold uppercase ${p.outcome === "hit" ? "bg-gain/15 text-gain" : p.outcome === "miss" ? "bg-loss/15 text-loss" : "bg-surface-2 text-muted"}`}>{p.outcome ?? "pending"}</span>
              </div>
              <p className="mt-1 text-sm">
                <span className={p.direction === "up" ? "text-gain" : p.direction === "down" ? "text-loss" : "text-muted"}>{p.direction === "up" ? "Bullish" : p.direction === "down" ? "Bearish" : "Neutral"}</span>
                <span className="num text-muted"> · {Math.round(p.confidence * 100)}% · {formatPrice(p.basePrice)} → {formatPrice(p.targetPrice)}</span>
              </p>
              <p className="mt-2 line-clamp-3 text-sm text-muted">{p.rationale.split("\n\n")[0]}</p>
              <p className="mt-2 text-xs text-faint">{formatDateTime(p.createdAt)} · resolves {formatDateTime(p.resolveAt)}{p.resolvedPrice != null ? ` at ${formatPrice(p.resolvedPrice)}` : ""}</p>
            </li>
          ))}
        </ul>
      )}
      <Disclaimer />
    </div>
  );
}
