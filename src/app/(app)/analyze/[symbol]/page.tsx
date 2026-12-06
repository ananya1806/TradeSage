import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { getDb } from "@/db";
import { positions } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getCandles, normalizeSymbol } from "@/lib/market";
import { getQuoteOr404 } from "@/lib/market/server";
import { allowsFractional } from "@/lib/market/catalog";
import { getFundamentals, hasFundamentals, type Fundamentals } from "@/lib/market/fundamentals";
import { getHeadlines } from "@/lib/news";
import { toLive } from "@/lib/liveTypes";
import { formatNumber, formatVolume } from "@/lib/money";
import { timeAgo } from "@/lib/ui";
import { LiveChange, LivePrice } from "@/components/live/LivePrice";
import { AnalyzeWorkbench } from "@/components/analyze/AnalyzeWorkbench";
import { CompanyLogo } from "@/components/CompanyLogo";
import { CompanyTabs } from "@/components/CompanyTabs";
import { Disclaimer } from "@/components/ui";

export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }) {
  return { title: `Analyze ${normalizeSymbol((await params).symbol) ?? ""}` };
}

/** Horizon analysis (intraday, short, long, custom), an options lab, fundamentals, shareholding and news. */
export default async function AnalyzePage({ params, searchParams }: { params: Promise<{ symbol: string }>; searchParams: Promise<{ tab?: string }> }) {
  const tabParam = (await searchParams).tab;
  const symbol = normalizeSymbol((await params).symbol);
  if (!symbol) notFound();
  const user = await requireUser();
  const db = await getDb();
  const quote = await getQuoteOr404(symbol);
  const [daily, intraday, weekly, held, fundamentals] = await Promise.all([
    getCandles(symbol, "1D"),
    getCandles(symbol, "15m"),
    getCandles(symbol, "1W"),
    db.select().from(positions).where(and(eq(positions.userId, user.id), eq(positions.symbol, symbol))).limit(1),
    hasFundamentals(symbol) ? getFundamentals(symbol) : Promise.resolve(null),
  ]);
  const headlines = await getHeadlines(symbol, quote.name, 8);
  const enc = encodeURIComponent(symbol);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <CompanyLogo symbol={symbol} name={quote.name} domain={fundamentals?.domain} size={44} />
          <div className="min-w-0">
          <Link prefetch={false} href={`/stocks/${enc}`} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"><ArrowLeft className="size-3.5" aria-hidden /> {symbol} overview</Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Analyze {symbol}</h1>
          <p className="truncate text-sm text-muted">{quote.name} · {quote.exchange} · {quote.currency}</p>
          </div>
        </div>
        <div className="text-right">
          <LivePrice symbol={symbol} initial={toLive(quote)} className="text-2xl font-semibold" />
          <div><LiveChange symbol={symbol} initial={toLive(quote)} absolute className="text-sm" /></div>
        </div>
      </div>

      <CompanyTabs symbol={symbol} active="analysis" />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <AnalyzeWorkbench
          symbol={symbol}
          currency={quote.currency}
          crypto={quote.type === "CRYPTO"}
          initial={toLive(quote)}
          daily={daily.candles.slice(-800)}
          intraday={intraday.candles.slice(-400)}
          weekly={weekly.candles.slice(-260)}
          held={held[0]?.quantity ?? 0}
          fractional={allowsFractional(quote.type)}
          valuation={fundamentals ? fundamentals.valuationInputs : null}
          initialTab={tabParam === "valuation" ? "valuation" : undefined}
        />
        <aside className="space-y-4">
          <KeyStats f={fundamentals} quote={{ high: quote.week52High, low: quote.week52Low, volume: quote.volume }} />
          <Shareholding f={fundamentals} india={symbol.endsWith(".NS") || symbol.endsWith(".BO")} />
          <section className="card card-pad">
            <h2 className="text-sm font-semibold">News</h2>
            {headlines.length === 0 ? <p className="mt-2 text-sm text-muted">No recent headlines found.</p> : (
              <ul className="mt-2 space-y-3">
                {headlines.map((h) => (
                  <li key={h.url}>
                    <a href={h.url} target="_blank" rel="noopener noreferrer nofollow" className="group block text-sm leading-snug hover:text-brand">
                      {h.title} <ExternalLink className="inline size-3 opacity-50 group-hover:opacity-100" aria-hidden />
                    </a>
                    <p className="mt-0.5 text-xs text-faint">{h.source}{h.publishedAt ? ` · ${timeAgo(h.publishedAt)}` : ""}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
      <Disclaimer />
    </div>
  );
}


function fmtStat(s: Fundamentals["stats"][number]) {
  if (s.value == null) return "–";
  if (s.kind === "pct") return `${s.value.toFixed(1)}%`;
  if (s.kind === "money" || s.kind === "count") return formatVolume(s.value);
  return formatNumber(s.value, 2);
}

function KeyStats({ f, quote }: { f: Fundamentals | null; quote: { high: number | null; low: number | null; volume: number | null } }) {
  return (
    <section className="card card-pad">
      <h2 className="text-sm font-semibold">Key statistics</h2>
      {f?.profile.sector && <p className="mt-1 text-xs text-muted">{f.profile.sector} · {f.profile.industry}{f.profile.country ? ` · ${f.profile.country}` : ""}{f.profile.employees ? ` · ${formatVolume(f.profile.employees)} staff` : ""}</p>}
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div className="flex justify-between gap-2"><dt className="text-muted">52w high</dt><dd className="num">{formatNumber(quote.high)}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-muted">52w low</dt><dd className="num">{formatNumber(quote.low)}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-muted">Volume</dt><dd className="num">{formatVolume(quote.volume)}</dd></div>
        {f?.stats.map((s) => (
          <div key={s.label} className="flex justify-between gap-2"><dt className="truncate text-muted">{s.label}</dt><dd className="num">{fmtStat(s)}</dd></div>
        ))}
      </dl>
      {!f && <p className="mt-3 text-xs text-faint">Company fundamentals are unavailable for this symbol right now.</p>}
      {f?.analyst && (
        <p className="mt-3 rounded-lg bg-surface-2/60 p-2.5 text-xs text-muted">
          Analyst consensus: <span className="font-semibold capitalize text-ink">{f.analyst.recommendation?.replace(/_/g, " ")}</span>
          {f.analyst.targetMean ? <> · mean target <span className="num text-ink">{formatNumber(f.analyst.targetMean)}</span></> : null}
          {f.analyst.opinions ? ` · ${f.analyst.opinions} analysts` : ""}
        </p>
      )}
      {f?.profile.summary && (
        <details className="mt-3 text-xs text-muted">
          <summary className="cursor-pointer text-ink">About the company</summary>
          <p className="mt-2 leading-relaxed">{f.profile.summary}</p>
        </details>
      )}
    </section>
  );
}

function Shareholding({ f, india }: { f: Fundamentals | null; india: boolean }) {
  const h = f?.holders;
  const rows = h
    ? ([
        [india ? "Promoters / insiders" : "Insiders", h.promotersPct, "#818cf8"],
        [india ? "Institutions (FII + DII)" : "Institutions", h.institutionsPct, "#5eead4"],
        ["Public / retail", h.publicPct, "#f59e0b"],
      ] as const)
    : [];
  return (
    <section className="card card-pad">
      <h2 className="text-sm font-semibold">Shareholding</h2>
      {!h ? <p className="mt-2 text-sm text-muted">Shareholding data is unavailable for this symbol.</p> : (
        <>
          <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-surface-2">
            {rows.map(([label, v, c]) => <div key={label} style={{ width: `${v ?? 0}%`, background: c }} title={`${label} ${v?.toFixed(1)}%`} />)}
          </div>
          <ul className="mt-3 space-y-1.5 text-sm">
            {rows.map(([label, v, c]) => (
              <li key={label} className="flex items-center justify-between"><span className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: c }} />{label}</span><span className="num">{v == null ? "–" : `${v.toFixed(1)}%`}</span></li>
            ))}
          </ul>
          {h.institutionsCount ? <p className="mt-2 text-xs text-muted">{h.institutionsCount.toLocaleString("en-US")} institutions hold shares.</p> : null}
          <p className="mt-2 text-[11px] text-faint">
            {india
              ? "Free data sources report insiders and institutions only. Exchange filings split institutions into FII (foreign) and DII (domestic); that split is not available without a paid feed."
              : "Public / retail is the remainder after insiders and institutions."}
          </p>
        </>
      )}
    </section>
  );
}
