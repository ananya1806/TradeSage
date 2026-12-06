import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getQuotes, normalizeSymbol } from "@/lib/market";
import { getQuoteOr404 } from "@/lib/market/server";
import { getFinancials, computeRatios, BALANCE_ITEMS, CASH_ITEMS, INCOME_ITEMS, type Financials, type StatementPeriod } from "@/lib/market/financials";
import { getFundamentals, hasFundamentals } from "@/lib/market/fundamentals";
import { getPeers } from "@/lib/market/peers";
import { getSecFilings } from "@/lib/market/sec";
import { toLive } from "@/lib/liveTypes";
import { formatNumber, formatPct, formatPrice, formatVolume } from "@/lib/money";
import { tone } from "@/lib/ui";
import { CompanyLogo } from "@/components/CompanyLogo";
import { CompanyTabs, type CompanyTab } from "@/components/CompanyTabs";
import { LiveChange, LivePrice } from "@/components/live/LivePrice";
import { Disclaimer, Empty } from "@/components/ui";

const VALID: CompanyTab[] = ["peers", "quarters", "pl", "balance", "cash", "ratios", "investors", "documents"];

export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }) {
  return { title: `${normalizeSymbol((await params).symbol) ?? "Company"} financials` };
}

const LABELS: Record<string, string> = {
  TotalRevenue: "Revenue", CostOfRevenue: "Cost of revenue", GrossProfit: "Gross profit", OperatingExpense: "Operating expenses", OperatingIncome: "Operating income", EBITDA: "EBITDA",
  InterestExpense: "Interest expense", PretaxIncome: "Profit before tax", TaxProvision: "Tax", NetIncome: "Net income", DilutedEPS: "Earnings per share (diluted)", DilutedAverageShares: "Diluted shares",
  TotalAssets: "Total assets", CurrentAssets: "Current assets", CashAndCashEquivalents: "Cash and equivalents", AccountsReceivable: "Receivables", Inventory: "Inventory", NetPPE: "Property and equipment",
  TotalLiabilitiesNetMinorityInterest: "Total liabilities", CurrentLiabilities: "Current liabilities", LongTermDebt: "Long-term debt", TotalDebt: "Total debt", StockholdersEquity: "Shareholders' equity", RetainedEarnings: "Retained earnings",
  OperatingCashFlow: "Cash from operations", InvestingCashFlow: "Cash from investing", FinancingCashFlow: "Cash from financing", CapitalExpenditure: "Capital spending", FreeCashFlow: "Free cash flow",
  RepurchaseOfCapitalStock: "Share buybacks", CashDividendsPaid: "Dividends paid",
};

function periodLabel(p: StatementPeriod, quarterly: boolean) {
  const d = new Date(`${p.date}T00:00:00Z`);
  return quarterly ? d.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }) : d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

function StatementTable({ title, items, periods, quarterly, currency }: { title: string; items: readonly string[]; periods: StatementPeriod[]; quarterly: boolean; currency: string | null }) {
  const rows = items.filter((k) => periods.some((p) => p.values[k] != null));
  if (!periods.length || !rows.length) return <Empty title="Not available" body="The free data source has no figures for this company and period. This is common for smaller or non-US listings." />;
  return (
    <section className="card overflow-hidden">
      <div className="flex items-baseline justify-between gap-3 px-4 pt-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-[11px] text-faint">{currency ?? ""} · compact units · oldest to newest</p>
      </div>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full text-sm">
          <thead><tr><th className="th sticky left-0 bg-surface">Item</th>{periods.map((p) => <th key={p.date} className="th text-right">{periodLabel(p, quarterly)}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((k) => (
              <tr key={k}>
                <td className="td sticky left-0 bg-surface font-medium text-muted">{LABELS[k] ?? k}</td>
                {periods.map((p) => {
                  const v = p.values[k];
                  const eps = k === "DilutedEPS";
                  return <td key={p.date} className={`td num text-right ${v != null && v < 0 ? "text-loss" : ""}`}>{v == null ? "–" : eps ? formatNumber(v, 2) : formatVolume(v)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RatioTable({ periods, quarterly }: { periods: StatementPeriod[]; quarterly: boolean }) {
  const rows = computeRatios(periods);
  if (!rows.length) return <Empty title="Not available" body="There aren't enough statement figures to calculate ratios for this company." />;
  return (
    <section className="card overflow-hidden">
      <h2 className="px-4 pt-4 text-sm font-semibold">Ratios from the {quarterly ? "quarterly" : "annual"} statements</h2>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full text-sm">
          <thead><tr><th className="th sticky left-0 bg-surface">Ratio</th>{periods.map((p) => <th key={p.date} className="th text-right">{periodLabel(p, quarterly)}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.label}>
                <td className="td sticky left-0 whitespace-normal bg-surface"><span className="font-medium">{r.label}</span><span className="block max-w-[260px] text-[11px] font-normal leading-snug text-muted">{r.hint}</span></td>
                {r.values.map((v, i) => <td key={i} className={`td num text-right ${r.kind === "pct" && v != null ? tone(v) : ""}`}>{v == null ? "–" : r.kind === "pct" ? `${(v * 100).toFixed(1)}%` : v.toFixed(2)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default async function FinancialsPage({ params, searchParams }: { params: Promise<{ symbol: string }>; searchParams: Promise<{ tab?: string }> }) {
  const symbol = normalizeSymbol((await params).symbol);
  if (!symbol) notFound();
  await requireUser();
  const tabParam = (await searchParams).tab as CompanyTab | undefined;
  const tab: CompanyTab = tabParam && VALID.includes(tabParam) ? tabParam : "pl";
  const enc = encodeURIComponent(symbol);
  const needsStatements = ["pl", "quarters", "balance", "cash", "ratios"].includes(tab);
  const hasData = hasFundamentals(symbol);

  const quote = await getQuoteOr404(symbol);
  const [fin, fundamentals] = await Promise.all([
    needsStatements && hasData ? getFinancials(symbol) : Promise.resolve(null),
    ["ratios", "peers", "investors", "documents"].includes(tab) && hasData ? getFundamentals(symbol) : Promise.resolve(null),
  ]);
  const live = toLive(quote);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <CompanyLogo symbol={symbol} name={quote.name} domain={fundamentals?.domain} size={44} />
          <div className="min-w-0">
            <Link prefetch={false} href={`/stocks/${enc}`} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"><ArrowLeft className="size-3.5" aria-hidden /> {symbol} overview</Link>
            <h1 className="truncate text-2xl font-semibold tracking-tight">{quote.name}</h1>
            <p className="truncate text-sm text-muted">{symbol} · {quote.exchange} · {quote.currency}</p>
          </div>
        </div>
        <div className="text-right">
          <LivePrice symbol={symbol} initial={live} className="text-2xl font-semibold" />
          <div><LiveChange symbol={symbol} initial={live} absolute className="text-sm" /></div>
        </div>
      </div>
      <CompanyTabs symbol={symbol} active={tab} />

      {!hasData && tab !== "documents" ? (
        <Empty title="No company financials" body="Statements and ratios exist for companies and funds. Indices, currencies, crypto and commodities don't have them." action={<Link prefetch={false} href={`/stocks/${enc}`} className="btn-primary btn-sm mt-2">Back to the chart</Link>} />
      ) : tab === "pl" ? (
        <StatementTable title="Profit & loss, yearly" items={INCOME_ITEMS} periods={fin?.annual ?? []} quarterly={false} currency={fin?.currency ?? null} />
      ) : tab === "quarters" ? (
        <StatementTable title="Quarterly results" items={INCOME_ITEMS} periods={fin?.quarterly ?? []} quarterly currency={fin?.currency ?? null} />
      ) : tab === "balance" ? (
        <StatementTable title="Balance sheet, yearly" items={BALANCE_ITEMS} periods={fin?.annual ?? []} quarterly={false} currency={fin?.currency ?? null} />
      ) : tab === "cash" ? (
        <StatementTable title="Cash flow, yearly" items={CASH_ITEMS} periods={fin?.annual ?? []} quarterly={false} currency={fin?.currency ?? null} />
      ) : tab === "ratios" ? (
        <RatiosTab fin={fin} stats={fundamentals?.stats ?? []} />
      ) : tab === "peers" ? (
        <PeersTab symbol={symbol} />
      ) : tab === "investors" ? (
        <InvestorsTab f={fundamentals} india={/\.(NS|BO)$/.test(symbol)} />
      ) : (
        <DocumentsTab symbol={symbol} website={fundamentals?.profile.website} />
      )}
      <p className="text-[11px] text-faint">Figures come from free public data (Yahoo Finance and, for US filings, the SEC). They are unofficial, can be incomplete or late, and should be checked against the company&apos;s own reports before relying on them.</p>
      <Disclaimer />
    </div>
  );
}

function RatiosTab({ fin, stats }: { fin: Financials | null; stats: { label: string; value: number | null; kind: string }[] }) {
  return (
    <div className="space-y-4">
      {stats.length > 0 && (
        <section className="card card-pad">
          <h2 className="text-sm font-semibold">Current valuation and quality</h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 lg:grid-cols-4">
            {stats.map((s) => <div key={s.label}><dt className="label">{s.label}</dt><dd className="num mt-0.5">{s.value == null ? "–" : s.kind === "pct" ? `${s.value.toFixed(1)}%` : s.kind === "money" || s.kind === "count" ? formatVolume(s.value) : formatNumber(s.value, 2)}</dd></div>)}
          </dl>
        </section>
      )}
      <RatioTable periods={fin?.annual ?? []} quarterly={false} />
    </div>
  );
}

async function PeersTab({ symbol }: { symbol: string }) {
  const peers = await getPeers(symbol);
  if (!peers.length) return <Empty title="No peers found" body="The free data source doesn't list similar companies for this symbol." />;
  const [quotes, funds] = await Promise.all([getQuotes([symbol, ...peers]), Promise.all([symbol, ...peers].map((s) => getFundamentals(s).catch(() => null)))]);
  const stat = (f: Awaited<ReturnType<typeof getFundamentals>>, label: string) => f?.stats.find((x) => x.label === label)?.value ?? null;
  const rows = [symbol, ...peers].map((s, i) => ({ s, q: quotes.get(s), f: funds[i] }));
  return (
    <section className="card overflow-hidden">
      <h2 className="px-4 pt-4 text-sm font-semibold">Peer comparison</h2>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full min-w-[760px] text-sm">
          <thead><tr><th className="th">Company</th><th className="th text-right">Price</th><th className="th text-right">Change</th><th className="th text-right">Market cap</th><th className="th text-right">P/E</th><th className="th text-right">P/B</th><th className="th text-right">ROE</th><th className="th text-right">Net margin</th><th className="th text-right">Revenue growth</th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map(({ s, q, f }) => (
              <tr key={s} className={s === symbol ? "bg-brand/5" : ""}>
                <td className="td"><Link prefetch={false} href={`/stocks/${encodeURIComponent(s)}`} className="flex items-center gap-2.5 hover:text-brand"><CompanyLogo symbol={s} name={q?.name} domain={f?.domain} size={26} /><span><span className="font-semibold">{s}</span><span className="block max-w-[180px] truncate text-xs text-muted">{q?.name}</span></span></Link></td>
                <td className="td num text-right">{q ? formatPrice(q.price, q.currency) : "–"}</td>
                <td className={`td num text-right ${q ? tone(q.changePct) : ""}`}>{q ? formatPct(q.changePct) : "–"}</td>
                <td className="td num text-right">{formatVolume(stat(f, "Market cap"))}</td>
                <td className="td num text-right">{formatNumber(stat(f, "P/E (TTM)"), 1)}</td>
                <td className="td num text-right">{formatNumber(stat(f, "Price / book"), 2)}</td>
                <td className="td num text-right">{stat(f, "Return on equity") == null ? "–" : `${stat(f, "Return on equity")!.toFixed(1)}%`}</td>
                <td className="td num text-right">{stat(f, "Net margin") == null ? "–" : `${stat(f, "Net margin")!.toFixed(1)}%`}</td>
                <td className="td num text-right">{stat(f, "Revenue growth") == null ? "–" : `${stat(f, "Revenue growth")!.toFixed(1)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-3 text-[11px] text-faint">Similar companies are chosen by Yahoo Finance and can include loose matches.</p>
    </section>
  );
}

function InvestorsTab({ f, india }: { f: Awaited<ReturnType<typeof getFundamentals>>; india: boolean }) {
  const h = f?.holders;
  if (!h && !f?.topHolders.length) return <Empty title="Not available" body="Shareholding data isn't available for this company from the free data source." />;
  const rows = h ? ([[india ? "Promoters / insiders" : "Insiders", h.promotersPct, "#818cf8"], [india ? "Institutions (FII + DII)" : "Institutions", h.institutionsPct, "#5eead4"], ["Public / retail", h.publicPct, "#f59e0b"]] as const) : [];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card card-pad">
        <h2 className="text-sm font-semibold">Who owns the company</h2>
        {h && (
          <>
            <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-surface-2">{rows.map(([l, v, c]) => <div key={l} style={{ width: `${v ?? 0}%`, background: c }} title={`${l} ${v?.toFixed(1)}%`} />)}</div>
            <ul className="mt-4 space-y-2 text-sm">{rows.map(([l, v, c]) => <li key={l} className="flex items-center justify-between"><span className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: c }} />{l}</span><span className="num font-medium">{v == null ? "–" : `${v.toFixed(1)}%`}</span></li>)}</ul>
            <p className="mt-3 text-[11px] text-faint">{india ? "Free sources report insiders and institutions only; the FII (foreign) and DII (domestic) split and promoter pledging need exchange filings." : "Public / retail is the remainder after insiders and institutions."}</p>
          </>
        )}
      </section>
      <section className="card overflow-hidden">
        <h2 className="px-4 pt-4 text-sm font-semibold">Largest institutional holders</h2>
        {f?.topHolders.length ? (
          <table className="mt-2 w-full text-sm">
            <thead><tr><th className="th">Holder</th><th className="th text-right">Shares</th><th className="th text-right">% held</th></tr></thead>
            <tbody className="divide-y divide-line">{f.topHolders.map((o) => <tr key={o.name}><td className="td max-w-[260px] truncate">{o.name}</td><td className="td num text-right">{formatVolume(o.shares)}</td><td className="td num text-right">{o.pct.toFixed(2)}%</td></tr>)}</tbody>
          </table>
        ) : <p className="px-4 py-4 text-sm text-muted">No holder list is available for this company.</p>}
      </section>
    </div>
  );
}

async function DocumentsTab({ symbol, website }: { symbol: string; website?: string }) {
  const filings = await getSecFilings(symbol);
  const base = symbol.replace(/\.(NS|BO)$/, "");
  const isIndia = /\.(NS|BO)$/.test(symbol);
  const links: { label: string; hint: string; url: string }[] = [
    ...(isIndia
      ? [
          { label: "NSE quote page", hint: "Official live quote, filings and corporate announcements", url: `https://www.nseindia.com/get-quote/equity/${encodeURIComponent(base)}` },
          { label: "NSE corporate filings", hint: "Annual reports, results, shareholding patterns", url: `https://www.nseindia.com/companies-listing/corporate-filings-announcements?symbol=${encodeURIComponent(base)}` },
          { label: "BSE announcements", hint: "Search the company on BSE India", url: "https://www.bseindia.com/corporates/ann.html" },
          { label: "Screener.in", hint: "Ten years of statements and ratios", url: `https://www.screener.in/company/${encodeURIComponent(base)}/consolidated/` },
        ]
      : []),
    { label: "Yahoo Finance", hint: "Statements, analyst notes and news", url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/` },
    ...(website ? [{ label: "Company website", hint: "Investor relations pages and annual reports", url: website }] : []),
  ];
  return (
    <div className="space-y-4">
      {filings.length > 0 && (
        <section className="card overflow-hidden">
          <h2 className="px-4 pt-4 text-sm font-semibold">Recent SEC filings</h2>
          <table className="mt-2 w-full text-sm">
            <thead><tr><th className="th">Date</th><th className="th">Form</th><th className="th">Document</th></tr></thead>
            <tbody className="divide-y divide-line">
              {filings.map((f) => (
                <tr key={f.url}>
                  <td className="td num text-muted">{f.date}</td>
                  <td className="td"><span className="rounded bg-surface-2 px-1.5 py-0.5 text-xs font-semibold">{f.form}</span></td>
                  <td className="td whitespace-normal"><a href={f.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-brand">{f.description} <ExternalLink className="size-3 opacity-60" aria-hidden /></a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section className="card card-pad">
        <h2 className="text-sm font-semibold">Official sources</h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {links.map((l) => (
            <li key={l.url}>
              <a href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-start justify-between gap-3 rounded-xl border border-line p-3 transition-colors hover:border-brand/40">
                <span><span className="block text-sm font-medium">{l.label}</span><span className="block text-xs text-muted">{l.hint}</span></span>
                <ExternalLink className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
        {!filings.length && !isIndia && <p className="mt-3 text-xs text-faint">Direct filing lists are available for US-listed companies. For other markets use the exchange or the company&apos;s investor relations site.</p>}
      </section>
    </div>
  );
}
