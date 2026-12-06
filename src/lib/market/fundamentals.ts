/**
 * Company fundamentals and shareholding from Yahoo's quoteSummary endpoint (free, keyless, but it
 * needs a session cookie plus "crumb" token). Results are cached for 12 hours per symbol, so a busy
 * symbol costs one upstream call twice a day. Every failure returns null and the page says so.
 */

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const TTL_MS = 12 * 3600_000;
const MODULES = ["price", "summaryDetail", "defaultKeyStatistics", "financialData", "assetProfile", "majorHoldersBreakdown", "institutionOwnership"].join(",");

export type Fundamentals = {
  profile: { sector?: string; industry?: string; country?: string; employees?: number; website?: string; summary?: string };
  stats: { label: string; value: number | null; kind: "money" | "pct" | "ratio" | "count" }[];
  holders: { promotersPct: number | null; institutionsPct: number | null; publicPct: number | null; institutionsCount: number | null } | null;
  analyst: { recommendation?: string; targetMean?: number; opinions?: number } | null;
  /** Raw inputs for the valuation models (statement currency, whole units). */
  valuationInputs: Omit<ValuationInputs, "price" | "currency">;
  /** Currency the price is quoted in, as Yahoo reports it. */
  quoteCurrency: string | null;
  /** The company's web domain, used to look up its logo. */
  domain: string | null;
  topHolders: { name: string; pct: number; shares: number | null }[];
};

import type { ValuationInputs } from "../valuation";

let session: { cookie: string; crumb: string; expires: number } | null = null;
const cache = new Map<string, { value: Fundamentals | null; expires: number }>();

async function getSession(): Promise<{ cookie: string; crumb: string } | null> {
  if (session && session.expires > Date.now()) return session;
  try {
    let cookie = "";
    for (const url of ["https://fc.yahoo.com/", "https://finance.yahoo.com/"]) {
      const res = await fetch(url, { headers: { "User-Agent": UA }, redirect: "manual", signal: AbortSignal.timeout(4000), cache: "no-store" });
      cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
      if (cookie) break;
    }
    if (!cookie) return null;
    const res = await fetch("https://query2.finance.yahoo.com/v1/test/getcrumb", { headers: { "User-Agent": UA, Cookie: cookie }, signal: AbortSignal.timeout(4000), cache: "no-store" });
    const crumb = res.ok ? (await res.text()).trim() : "";
    if (!crumb || crumb.includes("<") || crumb.length > 40) return null;
    session = { cookie, crumb, expires: Date.now() + 3600_000 };
    return session;
  } catch {
    return null;
  }
}

type Raw = { raw?: number } | number | undefined;
const n = (v: Raw): number | null => (typeof v === "number" ? v : v && typeof v.raw === "number" ? v.raw : null);

export function parseQuoteSummary(json: unknown): Fundamentals | null {
  const r = (json as { quoteSummary?: { result?: Record<string, Record<string, unknown>>[] } })?.quoteSummary?.result?.[0];
  if (!r) return null;
  const sd = (r.summaryDetail ?? {}) as Record<string, Raw>;
  const ks = (r.defaultKeyStatistics ?? {}) as Record<string, Raw>;
  const fd = (r.financialData ?? {}) as Record<string, Raw | string>;
  const ap = (r.assetProfile ?? {}) as Record<string, unknown>;
  const mh = (r.majorHoldersBreakdown ?? {}) as Record<string, Raw>;
  const pr = (r.price ?? {}) as Record<string, Raw>;
  const f = (k: string) => n(fd[k] as Raw);

  const insiders = n(mh.insidersPercentHeld) ?? n(ks.heldPercentInsiders);
  const inst = n(mh.institutionsPercentHeld) ?? n(ks.heldPercentInstitutions);
  const holders =
    insiders == null && inst == null
      ? null
      : {
          promotersPct: insiders == null ? null : insiders * 100,
          institutionsPct: inst == null ? null : inst * 100,
          publicPct: Math.max(0, 100 - (insiders ?? 0) * 100 - (inst ?? 0) * 100),
          institutionsCount: n(mh.institutionsCount),
        };

  const website = typeof ap.website === "string" && /^https?:\/\//.test(ap.website) ? ap.website : undefined;
  let domain: string | null = null;
  try {
    domain = website ? new URL(website).hostname.replace(/^www\./, "") : null;
  } catch {
    domain = null;
  }
  const ownership = ((r.institutionOwnership as { ownershipList?: { organization?: string; pctHeld?: Raw; position?: Raw }[] } | undefined)?.ownershipList ?? [])
    .map((o) => ({ name: String(o.organization ?? ""), pct: (n(o.pctHeld) ?? 0) * 100, shares: n(o.position) }))
    .filter((o) => o.name && o.pct > 0)
    .slice(0, 10);
  const num = (v: number | null) => (v != null && Number.isFinite(v) ? v : null);

  return {
    valuationInputs: {
      financialCurrency: typeof fd.financialCurrency === "string" ? fd.financialCurrency : null,
      sector: typeof ap.sector === "string" ? ap.sector : null,
      sharesOutstanding: num(n(ks.sharesOutstanding)),
      freeCashFlow: num(f("freeCashflow")),
      revenueGrowth: num(f("revenueGrowth")),
      earningsGrowth: num(f("earningsGrowth")),
      epsTrailing: num(n(ks.trailingEps)),
      epsForward: num(n(ks.forwardEps)),
      bookValuePerShare: num(n(ks.bookValue)),
      roe: num(f("returnOnEquity")),
      beta: num(n(sd.beta) ?? n(ks.beta)),
      targetMean: num(f("targetMeanPrice")),
    },
    quoteCurrency: typeof (r.price as Record<string, unknown> | undefined)?.currency === "string" ? ((r.price as Record<string, unknown>).currency as string) : null,
    domain,
    topHolders: ownership,
    profile: {
      sector: typeof ap.sector === "string" ? ap.sector : undefined,
      industry: typeof ap.industry === "string" ? ap.industry : undefined,
      country: typeof ap.country === "string" ? ap.country : undefined,
      employees: typeof ap.fullTimeEmployees === "number" ? ap.fullTimeEmployees : undefined,
      website,
      summary: typeof ap.longBusinessSummary === "string" ? ap.longBusinessSummary.slice(0, 900) : undefined,
    },
    stats: [
      { label: "Market cap", value: n(pr.marketCap) ?? n(sd.marketCap), kind: "money" },
      { label: "P/E (TTM)", value: n(sd.trailingPE), kind: "ratio" },
      { label: "Forward P/E", value: n(sd.forwardPE) ?? n(ks.forwardPE), kind: "ratio" },
      { label: "PEG", value: n(ks.pegRatio), kind: "ratio" },
      { label: "Price / book", value: n(ks.priceToBook), kind: "ratio" },
      { label: "EPS (TTM)", value: n(ks.trailingEps), kind: "ratio" },
      { label: "Dividend yield", value: n(sd.dividendYield) == null ? null : n(sd.dividendYield)! * 100, kind: "pct" },
      { label: "Beta", value: n(sd.beta) ?? n(ks.beta), kind: "ratio" },
      { label: "Revenue (TTM)", value: f("totalRevenue"), kind: "money" },
      { label: "Revenue growth", value: f("revenueGrowth") == null ? null : f("revenueGrowth")! * 100, kind: "pct" },
      { label: "Earnings growth", value: f("earningsGrowth") == null ? null : f("earningsGrowth")! * 100, kind: "pct" },
      { label: "Gross margin", value: f("grossMargins") == null ? null : f("grossMargins")! * 100, kind: "pct" },
      { label: "Operating margin", value: f("operatingMargins") == null ? null : f("operatingMargins")! * 100, kind: "pct" },
      { label: "Net margin", value: n(ks.profitMargins) == null ? null : n(ks.profitMargins)! * 100, kind: "pct" },
      { label: "Return on equity", value: f("returnOnEquity") == null ? null : f("returnOnEquity")! * 100, kind: "pct" },
      { label: "Debt / equity", value: f("debtToEquity"), kind: "ratio" },
      { label: "Current ratio", value: f("currentRatio"), kind: "ratio" },
      { label: "Free cash flow", value: f("freeCashflow"), kind: "money" },
      { label: "Shares outstanding", value: n(ks.sharesOutstanding), kind: "count" },
      { label: "Short % of float", value: n(ks.shortPercentOfFloat) == null ? null : n(ks.shortPercentOfFloat)! * 100, kind: "pct" },
    ].filter((s) => s.value != null && Number.isFinite(s.value)) as Fundamentals["stats"],
    holders,
    analyst:
      typeof fd.recommendationKey === "string" && fd.recommendationKey !== "none"
        ? { recommendation: fd.recommendationKey, targetMean: f("targetMeanPrice") ?? undefined, opinions: f("numberOfAnalystOpinions") ?? undefined }
        : null,
  };
}

export async function getFundamentals(symbol: string): Promise<Fundamentals | null> {
  const hit = cache.get(symbol);
  if (hit && hit.expires > Date.now()) return hit.value;
  let value: Fundamentals | null = null;
  const s = await getSession();
  if (s) {
    try {
      const url = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${MODULES}&crumb=${encodeURIComponent(s.crumb)}`;
      const res = await fetch(url, { headers: { "User-Agent": UA, Cookie: s.cookie, Accept: "application/json" }, signal: AbortSignal.timeout(5000), cache: "no-store" });
      if (res.status === 401 || res.status === 403) session = null;
      if (res.ok) value = parseQuoteSummary(await res.json());
    } catch {
      value = null;
    }
  }
  // Cache failures briefly so an outage does not cost a call per page view.
  cache.set(symbol, { value, expires: Date.now() + (value ? TTL_MS : 10 * 60_000) });
  return value;
}

/** Only companies and funds have fundamentals; skip the upstream call for FX, crypto, futures and indices. */
export function hasFundamentals(symbol: string): boolean {
  return !/=X$|=F$|-USD$|-USDT$|^\^/.test(symbol);
}
