/**
 * Fair-value estimates from public fundamentals: a discounted-cash-flow model with bear/base/bull
 * scenarios, a sensitivity grid and a reverse DCF, plus relative valuation (sector P/E, a Graham
 * growth formula and, for banks, a justified price-to-book).
 *
 * Everything here is an estimate that depends on stated assumptions. It is not "the real value",
 * and the UI says so. Pure functions only, so it runs identically on the server and in the browser.
 */

export type ValuationInputs = {
  price: number;
  /** Currency the share price is quoted in. */
  currency: string;
  /** Currency the financial statements are reported in (cash flow and EPS are in this one). */
  financialCurrency: string | null;
  sector: string | null;
  sharesOutstanding: number | null;
  /** Trailing free cash flow, statement currency, whole units. */
  freeCashFlow: number | null;
  revenueGrowth: number | null;
  earningsGrowth: number | null;
  epsTrailing: number | null;
  epsForward: number | null;
  bookValuePerShare: number | null;
  roe: number | null;
  beta: number | null;
  targetMean: number | null;
};

export type Assumptions = {
  /** Annual free-cash-flow growth for years 1 to 5. */
  growth: number;
  /** Discount rate (cost of equity). */
  discount: number;
  /** Growth after year 10, forever. */
  terminal: number;
};

export type MethodId = "dcf" | "pe" | "graham" | "pb";
export type Method = { id: MethodId; name: string; low: number; base: number; high: number; note: string };

export type SensitivityGrid = { discounts: number[]; terminals: number[]; cells: (number | null)[][] };

export type Verdict = "Significantly undervalued" | "Undervalued" | "Fairly valued" | "Overvalued" | "Significantly overvalued";

export type ValuationResult = {
  assumptions: Assumptions;
  methods: Method[];
  skipped: { id: MethodId; reason: string }[];
  fair: { low: number; base: number; high: number } | null;
  /** Fair value versus price: +20 means fair value is 20% above the price. */
  gapPct: number | null;
  verdict: Verdict | null;
  confidence: "High" | "Medium" | "Low";
  dcf: { projection: { year: number; growth: number; fcf: number; pv: number }[]; terminalPv: number; sensitivity: SensitivityGrid; impliedGrowth: number | null } | null;
  analystTarget: number | null;
};

const RF: Record<string, number> = { USD: 0.043, INR: 0.068, EUR: 0.026, GBP: 0.044, JPY: 0.012, CNY: 0.02, HKD: 0.038, CAD: 0.033, AUD: 0.042, CHF: 0.008, SGD: 0.03, KRW: 0.032, BRL: 0.13, ZAR: 0.09, TWD: 0.015 };
const COUNTRY_RISK: Record<string, number> = { INR: 0.015, CNY: 0.01, BRL: 0.03, ZAR: 0.03 };
/** Long-run median trailing P/E by Yahoo sector. Reference points, not forecasts. */
const SECTOR_PE: Record<string, number> = {
  Technology: 26, "Communication Services": 20, "Consumer Cyclical": 20, "Consumer Defensive": 21, Healthcare: 22, "Financial Services": 13,
  Energy: 11, Industrials: 20, "Basic Materials": 16, Utilities: 18, "Real Estate": 30,
};

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const riskFreeRate = (currency: string) => RF[currency] ?? 0.04;
export const isFinancial = (sector: string | null) => !!sector && /financial/i.test(sector);

/** Defaults a thoughtful analyst would start from: CAPM discount rate, shrunk growth, modest terminal growth. */
export function defaultAssumptions(i: ValuationInputs): Assumptions {
  const rf = riskFreeRate(i.currency);
  const beta = clamp(i.beta ?? 1, 0.6, 1.8);
  const discount = clamp(rf + beta * (0.05 + (COUNTRY_RISK[i.currency] ?? 0)), 0.07, 0.16);
  const terminal = clamp(rf * 0.55, 0.015, 0.045);
  const r = i.revenueGrowth == null ? null : clamp(i.revenueGrowth, -0.3, 0.5);
  const e = i.earningsGrowth == null ? null : clamp(i.earningsGrowth, -0.3, 0.5);
  const base = r != null && e != null ? 0.7 * r + 0.3 * e : (r ?? e ?? 0.05);
  // Past growth rarely lasts: pull it 40% of the way toward a plain 4%.
  const growth = clamp(0.6 * base + 0.4 * 0.04, -0.05, 0.25);
  return { growth, discount, terminal };
}

/** Free cash flow per year: `growth` for years 1 to 5, fading linearly to `terminal` by year 10. */
function projectFcf(fcf0: number, a: Assumptions): number[] {
  const out: number[] = [];
  let f = fcf0;
  for (let t = 1; t <= 10; t++) {
    const g = t <= 5 ? a.growth : a.growth + ((a.terminal - a.growth) * (t - 5)) / 5;
    f *= 1 + g;
    out.push(f);
  }
  return out;
}

/** Equity value per share, or null when the inputs can't support a DCF. */
export function dcfPerShare(fcf0: number, shares: number, a: Assumptions): number | null {
  if (!(fcf0 > 0) || !(shares > 0) || a.discount - a.terminal < 0.01) return null;
  const f = projectFcf(fcf0, a);
  let pv = 0;
  f.forEach((x, i) => (pv += x / (1 + a.discount) ** (i + 1)));
  const tv = (f[9] * (1 + a.terminal)) / (a.discount - a.terminal);
  return (pv + tv / (1 + a.discount) ** 10) / shares;
}

/** Bear and bull cases move all three assumptions against or with the company at once. */
export function scenarioAssumptions(a: Assumptions): { bear: Assumptions; base: Assumptions; bull: Assumptions } {
  return {
    bear: { growth: a.growth * 0.5 - 0.02, discount: a.discount + 0.015, terminal: Math.max(0.01, a.terminal - 0.005) },
    base: a,
    bull: { growth: Math.min(0.3, a.growth * 1.4 + 0.02), discount: Math.max(0.06, a.discount - 0.01), terminal: a.terminal + 0.005 },
  };
}

export function sensitivityGrid(fcf0: number, shares: number, a: Assumptions): SensitivityGrid {
  const discounts = [-0.02, -0.01, 0, 0.01, 0.02].map((d) => a.discount + d);
  const terminals = [-0.01, -0.005, 0, 0.005, 0.01].map((d) => Math.max(0, a.terminal + d));
  return { discounts, terminals, cells: discounts.map((discount) => terminals.map((terminal) => dcfPerShare(fcf0, shares, { ...a, discount, terminal }))) };
}

/** The year 1 to 5 growth rate the current price implies, found by bisection. Null if no rate fits. */
export function impliedGrowth(fcf0: number, shares: number, price: number, a: Assumptions): number | null {
  const at = (g: number) => dcfPerShare(fcf0, shares, { ...a, growth: g });
  let lo = -0.3;
  let hi = 0.6;
  const vLo = at(lo);
  const vHi = at(hi);
  if (vLo == null || vHi == null || price < vLo || price > vHi) return null;
  for (let k = 0; k < 50; k++) {
    const mid = (lo + hi) / 2;
    const v = at(mid);
    if (v == null) return null;
    if (v < price) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function valuate(i: ValuationInputs, custom?: Assumptions): ValuationResult {
  const a = custom ?? defaultAssumptions(i);
  const methods: Method[] = [];
  const skipped: ValuationResult["skipped"] = [];
  const sameCurrency = !i.financialCurrency || i.financialCurrency === i.currency;
  const financial = isFinancial(i.sector);
  let dcf: ValuationResult["dcf"] = null;

  // 1. DCF (not for banks, whose cash flow is not comparable)
  if (financial) skipped.push({ id: "dcf", reason: "Banks and insurers don't have meaningful free cash flow, so book-value methods are used instead." });
  else if (!sameCurrency) skipped.push({ id: "dcf", reason: `Financials are reported in ${i.financialCurrency} but the price is in ${i.currency}, so a DCF would mix currencies.` });
  else if (!i.freeCashFlow || i.freeCashFlow <= 0) skipped.push({ id: "dcf", reason: "Free cash flow is zero or negative, so a cash-flow forecast would not be reliable." });
  else if (!i.sharesOutstanding) skipped.push({ id: "dcf", reason: "Share count is unavailable." });
  else {
    const sc = scenarioAssumptions(a);
    const [bear, base, bull] = [sc.bear, sc.base, sc.bull].map((x) => dcfPerShare(i.freeCashFlow!, i.sharesOutstanding!, x));
    if (base == null) skipped.push({ id: "dcf", reason: "The discount rate is too close to the terminal growth rate to produce a stable value." });
    else {
      methods.push({ id: "dcf", name: "Discounted cash flow", low: bear ?? base * 0.7, base, high: bull ?? base * 1.3, note: "10-year free cash flow forecast discounted at your discount rate, plus a terminal value." });
      const f = projectFcf(i.freeCashFlow, a);
      const pvs = f.map((x, k) => x / (1 + a.discount) ** (k + 1));
      const tv = (f[9] * (1 + a.terminal)) / (a.discount - a.terminal);
      dcf = {
        projection: f.map((x, k) => ({ year: k + 1, growth: k < 5 ? a.growth : a.growth + ((a.terminal - a.growth) * (k - 4)) / 5, fcf: x, pv: pvs[k] })),
        terminalPv: tv / (1 + a.discount) ** 10,
        sensitivity: sensitivityGrid(i.freeCashFlow, i.sharesOutstanding, a),
        impliedGrowth: impliedGrowth(i.freeCashFlow, i.sharesOutstanding, i.price, a),
      };
    }
  }

  // 2. Sector P/E
  const eps = i.epsForward && i.epsForward > 0 ? i.epsForward : i.epsTrailing && i.epsTrailing > 0 ? i.epsTrailing : null;
  if (!sameCurrency) skipped.push({ id: "pe", reason: "Earnings are reported in a different currency from the price." });
  else if (!eps) skipped.push({ id: "pe", reason: "Earnings per share is zero, negative or unavailable." });
  else {
    const sectorPe = (i.sector && SECTOR_PE[i.sector]) || 18;
    const pe = sectorPe * (i.epsForward && i.epsForward > 0 ? 0.92 : 1);
    const v = eps * pe;
    methods.push({ id: "pe", name: "Sector P/E", low: v * 0.8, base: v, high: v * 1.2, note: `Earnings per share ${eps.toFixed(2)} × a typical ${pe.toFixed(1)}× multiple for ${i.sector ?? "the market"}.` });
  }

  // 3. Graham growth formula: EPS × (8.5 + 2g) × 4.4 / Y
  if (sameCurrency && i.epsTrailing && i.epsTrailing > 0 && !financial) {
    const g = clamp(a.growth * 100, 0, 12);
    const y = riskFreeRate(i.currency) * 100 + 1;
    const v = (i.epsTrailing * (8.5 + 2 * g) * 4.4) / Math.max(3, y);
    methods.push({ id: "graham", name: "Graham growth formula", low: v * 0.8, base: v, high: v * 1.2, note: `Benjamin Graham's formula with ${g.toFixed(1)}% growth and a ${y.toFixed(1)}% bond-plus-credit yield.` });
  } else if (!financial) skipped.push({ id: "graham", reason: "Needs positive trailing earnings in the price currency." });

  // 4. Justified price-to-book for banks and insurers
  if (financial) {
    if (sameCurrency && i.bookValuePerShare && i.bookValuePerShare > 0 && i.roe != null) {
      const roe = clamp(i.roe, 0.02, 0.3);
      const g = a.terminal;
      const pb = clamp((roe - g) / Math.max(0.01, a.discount - g), 0.3, 4);
      const v = i.bookValuePerShare * pb;
      methods.push({ id: "pb", name: "Justified price-to-book", low: v * 0.8, base: v, high: v * 1.2, note: `Book value ${i.bookValuePerShare.toFixed(2)} × (ROE ${(roe * 100).toFixed(1)}% − growth) ÷ (discount − growth) = ${pb.toFixed(2)}×.` });
    } else skipped.push({ id: "pb", reason: "Needs book value per share and return on equity." });
  }

  let fair: ValuationResult["fair"] = null;
  let confidence: ValuationResult["confidence"] = "Low";
  if (methods.length) {
    const bases = methods.map((m) => m.base);
    fair = { low: median(methods.map((m) => m.low)), base: median(bases), high: median(methods.map((m) => m.high)) };
    const spread = (Math.max(...bases) - Math.min(...bases)) / fair.base;
    confidence = methods.length >= 3 && spread <= 0.35 ? "High" : methods.length >= 2 && spread <= 0.7 ? "Medium" : "Low";
  }
  const gapPct = fair && i.price > 0 ? (fair.base / i.price - 1) * 100 : null;
  const verdict: Verdict | null =
    gapPct == null ? null : gapPct > 40 ? "Significantly undervalued" : gapPct > 15 ? "Undervalued" : gapPct < -40 ? "Significantly overvalued" : gapPct < -15 ? "Overvalued" : "Fairly valued";
  return { assumptions: a, methods, skipped, fair, gapPct, verdict, confidence, dcf, analystTarget: i.targetMean };
}
