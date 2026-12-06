import { describe, expect, it } from "vitest";
import { dailyReturns, diversificationScore, riskMetrics } from "./risk";
import { coachCards } from "./coach";
import type { PortfolioSummary } from "./portfolio";

const day = 86_400;
const series = (values: number[], flows: Record<number, number> = {}) => values.map((v, i) => ({ time: (20000 + i) * day, value: v, flow: flows[i] ?? 0 }));

describe("risk metrics", () => {
  it("ignores deposits when computing returns", () => {
    const r = dailyReturns(series([100, 100, 200, 200], { 2: 100 }));
    expect(r.map((x) => x.r)).toEqual([0, 0, 0]);
  });
  it("computes total return, drawdown and best/worst day", () => {
    const m = riskMetrics(series([100, 110, 99, 120, 120, 132]))!;
    expect(m.totalReturnPct).toBeCloseTo(32);
    expect(m.maxDrawdownPct).toBeCloseTo(-10);
    expect(m.bestDayPct).toBeCloseTo(21.21, 1);
    expect(m.worstDayPct).toBeCloseTo(-10);
  });
  it("estimates beta against a benchmark", () => {
    const bench = Array.from({ length: 40 }, (_, i) => ({ time: (20000 + i) * day, close: 100 * (1 + 0.01 * Math.sin(i)) }));
    const port = series(bench.map((b) => 1000 + (b.close - 100) * 20)); // 2x the benchmark's moves
    const m = riskMetrics(port, bench)!;
    expect(m.beta!).toBeGreaterThan(1.7);
    expect(m.beta!).toBeLessThan(2.3);
  });
  it("needs enough data", () => {
    expect(riskMetrics(series([100, 101]))).toBeNull();
  });
  it("scores diversification", () => {
    expect(diversificationScore([1, 1, 1, 1]).score).toBe(75);
    expect(diversificationScore([1]).score).toBe(0);
    expect(diversificationScore([10, 1]).effectiveHoldings).toBeCloseTo(1.2, 1);
  });
});

describe("coach", () => {
  const base = (over: Partial<PortfolioSummary>): PortfolioSummary => ({
    currency: "USD", cashCents: 0, holdings: [], holdingsValueCents: 0, equityCents: 0, netDepositsCents: 0, unrealizedPnlCents: 0,
    realizedPnlCents: 0, totalPnlCents: 0, totalReturnPct: 0, dayPnlCents: 0, tradeCount: 0, byMarket: [], byCurrency: [], ...over,
  });
  const holding = (symbol: string, value: number, weightPct: number, sector = "Technology", unrealizedPct = 0) => ({
    symbol, name: symbol, market: "US", sector, currency: "USD", quantity: 1, avgPrice: 1, price: 1, changePct: 0, marketValueCents: value,
    costBasisCents: value, unrealizedPnlCents: 0, unrealizedPct, dayPnlCents: 0, weightPct, source: "live" as const, fxRate: 1, dayBasePrice: 1,
  });

  it("flags concentration and the disposition effect", () => {
    const s = base({ cashCents: 10_000, equityCents: 110_000, holdingsValueCents: 100_000, holdings: [holding("TSLA", 90_000, 82), holding("AAPL", 10_000, 9)] });
    const now = Date.now();
    const sells = [10, 12, 8, 11].map((p, i) => ({ symbol: "X", side: "sell" as const, quantity: 1, price: 1, realizedPnlCents: p * 100, createdAt: new Date(now - i * 1000) }));
    const losses = [-60, -55].map((p, i) => ({ symbol: "Y", side: "sell" as const, quantity: 1, price: 1, realizedPnlCents: p * 100, createdAt: new Date(now - i * 1000) }));
    const cards = coachCards(s, [...sells, ...losses], new Map(), null);
    expect(cards.some((c) => c.title.startsWith("TSLA is 82%"))).toBe(true);
    expect(cards.some((c) => c.title === "Small wins, bigger losses")).toBe(true);
    expect(cards.some((c) => c.title.includes("in Technology"))).toBe(true);
  });
  it("nudges new users", () => {
    expect(coachCards(base({ cashCents: 100, equityCents: 100 }), [], new Map(), null)[0].title).toBe("Make your first trade");
  });
});
