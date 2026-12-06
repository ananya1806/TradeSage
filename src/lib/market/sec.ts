/**
 * Recent SEC filings for US-listed companies, from the SEC's free public API. The SEC asks callers
 * to identify themselves in the User-Agent; set SEC_CONTACT_EMAIL to your address.
 */
const UA = `TradeSage educational simulator ${process.env.SEC_CONTACT_EMAIL ?? "contact-not-set@example.com"}`;
const FORMS = new Set(["10-K", "10-Q", "8-K", "20-F", "6-K", "40-F", "DEF 14A", "S-1", "424B4"]);

export type Filing = { form: string; date: string; description: string; url: string };

let tickers: { at: number; map: Map<string, number> } | null = null;
const cache = new Map<string, { value: Filing[]; expires: number }>();

async function cikFor(symbol: string): Promise<number | null> {
  if (!tickers || Date.now() - tickers.at > 24 * 3600_000) {
    const res = await fetch("https://www.sec.gov/files/company_tickers.json", { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, { cik_str: number; ticker: string }>;
    tickers = { at: Date.now(), map: new Map(Object.values(json).map((x) => [x.ticker.toUpperCase(), x.cik_str])) };
  }
  return tickers.map.get(symbol.toUpperCase()) ?? null;
}

export function parseFilings(json: unknown, cik: number): Filing[] {
  const r = (json as { filings?: { recent?: Record<string, string[]> } })?.filings?.recent;
  if (!r?.form) return [];
  const out: Filing[] = [];
  for (let i = 0; i < r.form.length && out.length < 20; i++) {
    if (!FORMS.has(r.form[i]) || !r.accessionNumber?.[i] || !r.primaryDocument?.[i]) continue;
    out.push({
      form: r.form[i],
      date: r.filingDate?.[i] ?? "",
      description: r.primaryDocDescription?.[i] || r.form[i],
      url: `https://www.sec.gov/Archives/edgar/data/${cik}/${r.accessionNumber[i].replace(/-/g, "")}/${r.primaryDocument[i]}`,
    });
  }
  return out;
}

/** Empty for non-US companies (the caller links out to the local exchange instead). */
export async function getSecFilings(symbol: string): Promise<Filing[]> {
  if (/[.=^]/.test(symbol)) return [];
  const hit = cache.get(symbol);
  if (hit && hit.expires > Date.now()) return hit.value;
  let value: Filing[] = [];
  try {
    const cik = await cikFor(symbol);
    if (cik) {
      const res = await fetch(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8000), cache: "no-store" });
      if (res.ok) value = parseFilings(await res.json(), cik);
    }
  } catch {
    value = [];
  }
  cache.set(symbol, { value, expires: Date.now() + (value.length ? 6 * 3600_000 : 10 * 60_000) });
  return value;
}
