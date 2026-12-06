/**
 * Currency conversion. Live rates come from Yahoo FX pairs (e.g. EURUSD=X); if unreachable we
 * fall back to approximate reference rates so balances still render (marked as approximate).
 */
import { fetchLiveQuote } from "./live";

export const ACCOUNT_CURRENCIES = ["USD", "INR", "EUR", "GBP", "JPY", "CNY", "HKD", "CAD", "AUD", "CHF", "SGD", "KRW"] as const;
export type AccountCurrency = (typeof ACCOUNT_CURRENCIES)[number];

export function isAccountCurrency(v: string): v is AccountCurrency {
  return (ACCOUNT_CURRENCIES as readonly string[]).includes(v);
}

/** Approximate units per 1 USD. Fallback only. */
const REFERENCE_PER_USD: Record<string, number> = {
  USD: 1, INR: 88, EUR: 0.86, GBP: 0.75, JPY: 150, CNY: 7.1, HKD: 7.8, CAD: 1.38, AUD: 1.52, CHF: 0.8, SGD: 1.3, KRW: 1400,
  DKK: 6.4, SEK: 9.6, NOK: 10.2, ZAR: 18, ILS: 3.6, TWD: 31, BRL: 5.5, MXN: 18.5,
};

const TTL_MS = 60_000;
const cache = new Map<string, { rate: number; live: boolean; expires: number }>();

export type FxRate = { rate: number; live: boolean };
export type FxFn = (from: string, to: string) => Promise<FxRate>;

function referenceRate(from: string, to: string): number | null {
  const a = REFERENCE_PER_USD[from];
  const b = REFERENCE_PER_USD[to];
  return a && b ? b / a : null;
}

/** Units of `to` per 1 unit of `from`. */
export const getFxRate: FxFn = async (from, to) => {
  if (from === to) return { rate: 1, live: true };
  const key = `${from}${to}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return { rate: hit.rate, live: hit.live };

  const q = await fetchLiveQuote(`${from}${to}=X`);
  let rate = q && q !== "notfound" && q.price > 0 ? q.price : null;
  let live = rate != null;
  if (rate == null) {
    rate = referenceRate(from, to);
    live = false;
  }
  if (rate == null) throw new Error(`No exchange rate for ${from} to ${to}`);
  cache.set(key, { rate, live, expires: Date.now() + TTL_MS });
  return { rate, live };
};
