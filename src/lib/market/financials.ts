/**
 * Annual and quarterly financial statements from Yahoo's free fundamentals-timeseries endpoint.
 * Unofficial and uneven: depth is usually about four years annual and five quarters, and some
 * listings (especially smaller non-US ones) return nothing. Every failure yields null and the page
 * says the data is unavailable instead of guessing. Cached for 12 hours per symbol.
 */

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const TTL_MS = 12 * 3600_000;

export const INCOME_ITEMS = ["TotalRevenue", "CostOfRevenue", "GrossProfit", "OperatingExpense", "OperatingIncome", "EBITDA", "InterestExpense", "PretaxIncome", "TaxProvision", "NetIncome", "DilutedEPS", "DilutedAverageShares"] as const;
export const BALANCE_ITEMS = ["TotalAssets", "CurrentAssets", "CashAndCashEquivalents", "AccountsReceivable", "Inventory", "NetPPE", "TotalLiabilitiesNetMinorityInterest", "CurrentLiabilities", "LongTermDebt", "TotalDebt", "StockholdersEquity", "RetainedEarnings"] as const;
export const CASH_ITEMS = ["OperatingCashFlow", "InvestingCashFlow", "FinancingCashFlow", "CapitalExpenditure", "FreeCashFlow", "RepurchaseOfCapitalStock", "CashDividendsPaid"] as const;
const ALL_ITEMS = [...INCOME_ITEMS, ...BALANCE_ITEMS, ...CASH_ITEMS];

export type StatementPeriod = { date: string; values: Record<string, number> };
export type Financials = { currency: string | null; annual: StatementPeriod[]; quarterly: StatementPeriod[] };

const cache = new Map<string, { value: Financials | null; expires: number }>();

type Series = { asOfDate?: string; currencyCode?: string; reportedValue?: { raw?: number } };
type TsResult = { meta?: { type?: string[] } } & Record<string, unknown>;

/** Turns the raw timeseries response into one row per reporting date. */
export function parseTimeseries(json: unknown, prefix: "annual" | "quarterly"): { periods: StatementPeriod[]; currency: string | null } {
  const result = (json as { timeseries?: { result?: TsResult[] } })?.timeseries?.result ?? [];
  const byDate = new Map<string, Record<string, number>>();
  let currency: string | null = null;
  for (const r of result) {
    const type = r.meta?.type?.[0];
    if (!type?.startsWith(prefix)) continue;
    const item = type.slice(prefix.length);
    const rows = r[type];
    if (!Array.isArray(rows)) continue;
    for (const row of rows as (Series | null)[]) {
      const raw = row?.reportedValue?.raw;
      if (!row?.asOfDate || typeof raw !== "number" || !Number.isFinite(raw)) continue;
      currency ??= row.currencyCode ?? null;
      const cur = byDate.get(row.asOfDate) ?? {};
      cur[item] = raw;
      byDate.set(row.asOfDate, cur);
    }
  }
  const periods = [...byDate.entries()].map(([date, values]) => ({ date, values })).sort((a, b) => a.date.localeCompare(b.date));
  return { periods, currency };
}

async function fetchSet(symbol: string, prefix: "annual" | "quarterly"): Promise<{ periods: StatementPeriod[]; currency: string | null }> {
  const types = ALL_ITEMS.map((i) => `${prefix}${i}`).join(",");
  const p1 = Math.floor(Date.UTC(new Date().getUTCFullYear() - 6, 0, 1) / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86_400;
  const url = `https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(symbol)}?symbol=${encodeURIComponent(symbol)}&type=${types}&period1=${p1}&period2=${p2}&merge=false&padTimeSeries=false`;
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (!res.ok) return { periods: [], currency: null };
  return parseTimeseries(await res.json(), prefix);
}

export async function getFinancials(symbol: string): Promise<Financials | null> {
  const hit = cache.get(symbol);
  if (hit && hit.expires > Date.now()) return hit.value;
  let value: Financials | null = null;
  try {
    const [a, q] = await Promise.all([fetchSet(symbol, "annual"), fetchSet(symbol, "quarterly")]);
    if (a.periods.length || q.periods.length) value = { currency: a.currency ?? q.currency, annual: a.periods.slice(-5), quarterly: q.periods.slice(-8) };
  } catch {
    value = null;
  }
  cache.set(symbol, { value, expires: Date.now() + (value ? TTL_MS : 10 * 60_000) });
  return value;
}

// ---------------------------------------------------------------------------- ratios

export type RatioRow = { label: string; hint: string; kind: "pct" | "ratio"; values: (number | null)[] };

const div = (a: number | undefined, b: number | undefined) => (a != null && b != null && b !== 0 ? a / b : null);

/** Ratios per period, computed from the statements (not taken from a vendor). Growth compares with the previous period. */
export function computeRatios(periods: StatementPeriod[]): RatioRow[] {
  const v = (p: StatementPeriod, k: string) => p.values[k];
  const growth = (k: string) => periods.map((p, i) => (i === 0 ? null : div(v(p, k) != null && v(periods[i - 1], k) != null ? v(p, k)! - v(periods[i - 1], k)! : undefined, Math.abs(v(periods[i - 1], k) ?? 0))));
  const pctOf = (num: string, den: string) => periods.map((p) => div(v(p, num), v(p, den)));
  const rows: RatioRow[] = [
    { label: "Revenue growth", hint: "Change in sales versus the previous period.", kind: "pct", values: growth("TotalRevenue") },
    { label: "Net income growth", hint: "Change in profit versus the previous period.", kind: "pct", values: growth("NetIncome") },
    { label: "Gross margin", hint: "Share of sales left after the direct cost of making the product.", kind: "pct", values: pctOf("GrossProfit", "TotalRevenue") },
    { label: "Operating margin", hint: "Share of sales left after running costs, before interest and tax.", kind: "pct", values: pctOf("OperatingIncome", "TotalRevenue") },
    { label: "Net margin", hint: "Share of sales that ends up as profit.", kind: "pct", values: pctOf("NetIncome", "TotalRevenue") },
    { label: "Return on equity", hint: "Profit as a share of shareholders' equity: how well owners' money is used.", kind: "pct", values: pctOf("NetIncome", "StockholdersEquity") },
    { label: "Return on assets", hint: "Profit as a share of everything the company owns.", kind: "pct", values: pctOf("NetIncome", "TotalAssets") },
    { label: "Free cash flow margin", hint: "Cash left after investment, as a share of sales.", kind: "pct", values: pctOf("FreeCashFlow", "TotalRevenue") },
    { label: "Debt to equity", hint: "Borrowings relative to shareholders' equity. Lower is safer.", kind: "ratio", values: pctOf("TotalDebt", "StockholdersEquity") },
    { label: "Current ratio", hint: "Short-term assets divided by short-term bills. Above 1 means it can pay them.", kind: "ratio", values: pctOf("CurrentAssets", "CurrentLiabilities") },
    {
      label: "Interest cover",
      hint: "Operating profit divided by interest paid. Higher means debt is easier to service.",
      kind: "ratio",
      values: periods.map((p) => div(v(p, "OperatingIncome"), v(p, "InterestExpense") != null ? Math.abs(v(p, "InterestExpense")!) : undefined)),
    },
  ];
  return rows.filter((r) => r.values.some((x) => x != null));
}
