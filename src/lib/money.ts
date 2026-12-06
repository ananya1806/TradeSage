/**
 * Money balances are integer minor units ("cents") of the account currency.
 * Instrument prices are floats in the instrument's own currency.
 */

const fmtCache = new Map<string, Intl.NumberFormat>();
function fmt(key: string, make: () => Intl.NumberFormat) {
  let f = fmtCache.get(key);
  if (!f) fmtCache.set(key, (f = make()));
  return f;
}

function currencyFormatter(currency: string, compact = false) {
  return fmt(`${currency}|${compact}`, () => {
    try {
      return new Intl.NumberFormat("en-US", { style: "currency", currency, notation: compact ? "compact" : "standard", maximumFractionDigits: compact ? 2 : undefined });
    } catch {
      return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
    }
  });
}

/** Formats an amount of account-currency minor units. */
export function formatMoney(cents: number, currency = "USD"): string {
  return currencyFormatter(currency).format(cents / 100);
}

export function formatMoneyCompact(cents: number, currency = "USD"): string {
  return currencyFormatter(currency, true).format(cents / 100);
}

export function formatSignedMoney(cents: number, currency = "USD"): string {
  const sign = cents > 0 ? "+" : cents < 0 ? "−" : "";
  return `${sign}${formatMoney(Math.abs(cents), currency)}`;
}

/** Decimals that suit the size of a price: 1.0832 for FX, 0.1523 for DOGE, 2 for stocks. */
export function priceDecimals(price: number): number {
  const a = Math.abs(price);
  if (a === 0) return 2;
  if (a < 0.01) return 6;
  if (a < 1) return 4;
  if (a < 10) return 4;
  return 2;
}

/** Formats an instrument price in its own currency. */
export function formatPrice(price: number, currency?: string, decimals?: number): string {
  const d = decimals ?? priceDecimals(price);
  if (!currency) return price.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return fmt(`p|${currency}|${d}`, () => {
    try {
      return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: d, maximumFractionDigits: d });
    } catch {
      return new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
    }
  }).format(price);
}

export function formatPct(value: number, digits = 2): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)}%`;
}

export function formatNumber(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "–";
  return v.toLocaleString("en-US", { maximumFractionDigits: digits });
}

export function formatVolume(v: number | null | undefined): string {
  if (v == null) return "–";
  return fmt("vol", () => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 })).format(v);
}

export function formatQty(q: number): string {
  return q.toLocaleString("en-US", { maximumFractionDigits: 8 });
}

/** Legacy helper kept for admin aggregates that are already in USD. */
export const formatUsd = (cents: number) => formatMoney(cents, "USD");
export const formatUsdCompact = (cents: number) => formatMoneyCompact(cents, "USD");
