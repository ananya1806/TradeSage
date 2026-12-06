import { describe, expect, it } from "vitest";
import { analyzeHorizon, analyzeOption, blackScholes, normCdf, strikeLadder, supportResistance, touchProbability } from "./analysis";
import type { Candle } from "./market/types";

function bars(n: number, drift = 0.0005, wobble = 0.015): Candle[] {
  const out: Candle[] = [];
  let p = 100;
  for (let i = 0; i < n; i++) {
    const o = p;
    p = p * Math.exp(drift + Math.sin(i * 1.7) * wobble);
    out.push({ time: 1_600_000_000 + i * 86_400, open: o, high: Math.max(o, p) * 1.005, low: Math.min(o, p) * 0.995, close: p, volume: 1e6 });
  }
  return out;
}

describe("math helpers", () => {
  it("normal CDF matches known values", () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 6);
    expect(normCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normCdf(-1)).toBeCloseTo(0.1587, 3);
  });

  it("Black-Scholes matches the textbook example and put-call parity", () => {
    // Hull: S=42, K=40, r=10%, vol=20%, T=0.5 → call 4.76, put 0.81
    expect(blackScholes("call", 42, 40, 0.5, 0.1, 0.2)).toBeCloseTo(4.76, 2);
    expect(blackScholes("put", 42, 40, 0.5, 0.1, 0.2)).toBeCloseTo(0.81, 2);
    const c = blackScholes("call", 100, 105, 0.3, 0.05, 0.3);
    const p = blackScholes("put", 100, 105, 0.3, 0.05, 0.3);
    expect(c - p).toBeCloseTo(100 - 105 * Math.exp(-0.05 * 0.3), 6);
  });

  it("touch probability is about twice the end-above probability for a driftless path", () => {
    const touch = touchProbability(100, 110, 0.045, 0.3, 0.5);
    expect(touch).toBeGreaterThan(0.3);
    expect(touch).toBeLessThan(0.7);
    expect(touchProbability(100, 100, 0, 0.3, 1)).toBe(1);
    expect(touchProbability(100, 80, 0, 0.3, 0.5)).toBeGreaterThan(touchProbability(100, 70, 0, 0.3, 0.5));
  });
});

describe("analyzeHorizon", () => {
  it("produces ordered ranges, scenario P&L and a probability", () => {
    const daily = bars(400);
    const price = daily[daily.length - 1].close;
    const a = analyzeHorizon(daily, daily, price, 14, 10, false)!;
    expect(a.range95[0]).toBeLessThan(a.range68[0]);
    expect(a.range68[0]).toBeLessThan(price);
    expect(a.range68[1]).toBeGreaterThan(price);
    expect(a.range95[1]).toBeGreaterThan(a.range68[1]);
    expect(a.probUp).toBeGreaterThan(0);
    expect(a.probUp).toBeLessThan(1);
    expect(a.scenarios[0].pnl).toBeCloseTo((a.scenarios[0].price - price) * 10, 6);
    expect(Math.abs(a.driftAnnualPct)).toBeLessThanOrEqual(30);
  });

  it("widens the range with a longer horizon", () => {
    const daily = bars(400);
    const price = daily[daily.length - 1].close;
    const short = analyzeHorizon(daily, daily, price, 5, 1, false)!;
    const long = analyzeHorizon(daily, daily, price, 365, 1, false)!;
    expect(long.range68[1] - long.range68[0]).toBeGreaterThan(short.range68[1] - short.range68[0]);
  });

  it("needs enough history", () => {
    expect(analyzeHorizon(bars(10), [], 100, 5, 1, false)).toBeNull();
  });

  it("finds supports below and resistances above price", () => {
    const daily = bars(300, 0, 0.03);
    const price = daily[daily.length - 1].close;
    const { supports, resistances } = supportResistance(daily, price);
    expect(supports.every((s) => s.price < price)).toBe(true);
    expect(resistances.every((s) => s.price > price)).toBe(true);
  });
});

describe("analyzeOption", () => {
  const base = { spot: 100, strike: 100, days: 30, vol: 0.25, rate: 0.04, contracts: 1, multiplier: 100 } as const;

  it("long call: limited loss, unlimited profit, breakeven above strike", () => {
    const r = analyzeOption({ ...base, kind: "call", side: "buy" });
    expect(r.maxProfit).toBeNull();
    expect(r.maxLoss).toBeCloseTo(r.premium * 100, 6);
    expect(r.breakeven).toBeCloseTo(100 + r.premium, 6);
    expect(r.delta).toBeGreaterThan(0.45);
    expect(r.delta).toBeLessThan(0.6);
    expect(r.theta).toBeLessThan(0);
    expect(r.probProfit).toBeLessThan(r.probItm);
  });

  it("short put mirrors the long put", () => {
    const long = analyzeOption({ ...base, kind: "put", side: "buy" });
    const short = analyzeOption({ ...base, kind: "put", side: "sell" });
    expect(short.maxProfit).toBeCloseTo(long.maxLoss!, 6);
    expect(short.probProfit).toBeCloseTo(1 - long.probProfit, 6);
    expect(short.delta).toBeCloseTo(-long.delta, 6);
    expect(short.payoff[0].pnl).toBeCloseTo(-long.payoff[0].pnl, 6);
  });

  it("uses a custom premium when given", () => {
    const r = analyzeOption({ ...base, kind: "call", side: "buy", premium: 5 });
    expect(r.premium).toBe(5);
    expect(r.breakeven).toBe(105);
  });

  it("builds a strike ladder around spot", () => {
    const ladder = strikeLadder(2463.5);
    expect(ladder).toHaveLength(11);
    expect(Math.min(...ladder)).toBeLessThan(2463.5);
    expect(Math.max(...ladder)).toBeGreaterThan(2463.5);
  });
});

describe("parseQuoteSummary", () => {
  it("maps Yahoo modules to stats and shareholding", async () => {
    const { parseQuoteSummary } = await import("./market/fundamentals");
    const f = parseQuoteSummary({
      quoteSummary: {
        result: [
          {
            summaryDetail: { trailingPE: { raw: 24.5 }, dividendYield: { raw: 0.012 } },
            defaultKeyStatistics: { priceToBook: { raw: 3.1 } },
            financialData: { revenueGrowth: { raw: 0.08 }, recommendationKey: "buy", targetMeanPrice: { raw: 210 } },
            assetProfile: { sector: "Technology", website: "javascript:alert(1)" },
            majorHoldersBreakdown: { insidersPercentHeld: { raw: 0.5 }, institutionsPercentHeld: { raw: 0.3 } },
            price: { marketCap: { raw: 1e12 } },
          },
        ],
      },
    })!;
    expect(f.stats.find((s) => s.label === "P/E (TTM)")?.value).toBe(24.5);
    expect(f.stats.find((s) => s.label === "Dividend yield")?.value).toBeCloseTo(1.2);
    expect(f.holders).toEqual({ promotersPct: 50, institutionsPct: 30, publicPct: 20, institutionsCount: null });
    expect(f.profile.website).toBeUndefined();
    expect(f.analyst?.recommendation).toBe("buy");
    expect(parseQuoteSummary({})).toBeNull();
  });
});
