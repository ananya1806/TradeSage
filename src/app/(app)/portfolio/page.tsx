import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/db";
import { getPortfolioSeries, getPortfolioSummary } from "@/lib/portfolio";
import { matchOrdersForUser } from "@/lib/orders";
import { formatMoney, formatPct, formatPrice, formatQty, formatSignedMoney } from "@/lib/money";
import { tone } from "@/lib/ui";
import { Donut } from "@/components/Chart";
import { EquityChart } from "@/components/EquityChart";
import { Empty, PageHeader, Stat } from "@/components/ui";
import { LiveAccountStats, LiveHoldingsTable } from "@/components/live/LivePortfolio";
import { ActionForm, Submit } from "@/components/ActionForm";
import { coachSummaryAction } from "@/actions/coach";
import { coachCards, loadCoachInputs } from "@/lib/coach";
import { diversificationScore, riskMetrics } from "@/lib/risk";
import { getCandles } from "@/lib/market";

export const metadata = { title: "Portfolio" };

export default async function PortfolioPage() {
  const user = await requireUser();
  const db = await getDb();
  await matchOrdersForUser(db, user.id);
  const [s, series, inputs, spy] = await Promise.all([
    getPortfolioSummary(db, user.id),
    getPortfolioSeries(db, user.id, 365),
    loadCoachInputs(db, user.id),
    getCandles("SPY", "1D"),
  ]);
  const risk = riskMetrics(series, spy.candles);
  const div = diversificationScore(s.holdings.map((h) => h.marketValueCents));
  const cards = coachCards(s, inputs.recent, inputs.openSince, risk);
  const cur = s.currency;
  const base = { currency: cur, cashCents: s.cashCents, netDepositsCents: s.netDepositsCents, realizedPnlCents: s.realizedPnlCents, holdings: s.holdings };
  const bySector = Object.entries(s.holdings.reduce<Record<string, number>>((m, h) => ({ ...m, [h.sector]: (m[h.sector] ?? 0) + h.marketValueCents }), {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  return (
    <div className="space-y-5">
      <PageHeader title="Portfolio" subtitle={`Valued in ${cur} at live prices and exchange rates`} />
      <LiveAccountStats variant="portfolio" base={base} />
      <section className="card card-pad"><h2 className="mb-2 font-semibold">Account value · 1 year</h2><EquityChart points={series} currency={cur} height={280} /></section>
      <section aria-labelledby="risk">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="risk" className="font-semibold">Risk &amp; analytics</h2>
          <p className="text-xs text-muted">Time-weighted, excluding deposits · risk-free rate 0% · beta vs S&amp;P 500 (SPY)</p>
        </div>
        {risk ? (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ["Time-weighted return", formatPct(risk.totalReturnPct), risk.totalReturnPct],
              ["Volatility (annual)", `${risk.annualVolPct.toFixed(1)}%`, 0],
              ["Sharpe ratio", risk.sharpe == null ? "–" : risk.sharpe.toFixed(2), risk.sharpe ?? 0],
              ["Max drawdown", `${risk.maxDrawdownPct.toFixed(1)}%`, risk.maxDrawdownPct],
              ["Beta vs S&P 500", risk.beta == null ? "–" : risk.beta.toFixed(2), 0],
              ["Diversification", s.holdings.length ? `${div.score}/100` : "–", 0],
            ].map(([k, v, t]) => (
              <div key={k as string} className="card card-pad">
                <dt className="label">{k}</dt>
                <dd className={`num mt-1.5 text-xl font-semibold ${tone(t as number)}`}>{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="card card-pad text-sm text-muted">Risk metrics appear after about a week of account history.</p>
        )}
      </section>
      <section className="card card-pad" aria-labelledby="coach">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="coach" className="font-semibold">Portfolio coach</h2>
            <p className="text-sm text-muted">Behaviour and risk feedback from your positions and the last 6 months of trades.</p>
          </div>
          <ActionForm action={coachSummaryAction} className="w-full space-y-2 sm:w-auto">
            <Submit className="btn-ghost btn-sm">Get AI summary</Submit>
          </ActionForm>
        </div>
        <ul className="mt-4 grid gap-3 md:grid-cols-2">
          {cards.map((c) => (
            <li key={c.title} className={`rounded-xl border p-4 ${c.tone === "risk" ? "border-loss/30 bg-loss/5" : c.tone === "warn" ? "border-amber-300/25 bg-amber-300/5" : "border-gain/25 bg-gain/5"}`}>
              <p className={`text-sm font-semibold ${c.tone === "risk" ? "text-loss" : c.tone === "warn" ? "text-amber-300" : "text-gain"}`}>{c.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">{c.detail}</p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-faint">Feedback from a simulator using virtual money, not financial advice.</p>
      </section>
      <div className="grid gap-4 md:grid-cols-3">
        <section className="card card-pad"><h2 className="mb-3 font-semibold">By market</h2><Donut slices={s.byMarket} /></section>
        <section className="card card-pad"><h2 className="mb-3 font-semibold">By currency</h2><Donut slices={s.byCurrency} /></section>
        <section className="card card-pad"><h2 className="mb-3 font-semibold">By sector</h2><Donut slices={bySector} /></section>
      </div>
      {s.holdings.length === 0 ? (
        <Empty title="No open positions" body="Buy a stock, ETF, crypto or currency to see it here with live profit and loss." action={<Link prefetch={false} href="/markets" className="btn-primary btn-sm mt-2">Browse markets</Link>} />
      ) : (
        <div className="card"><LiveHoldingsTable base={base} /></div>
      )}
    </div>
  );
}
