import { describe, expect, it } from "vitest";
import { dcfPerShare, defaultAssumptions, impliedGrowth, scenarioAssumptions, sensitivityGrid, valuate, type ValuationInputs } from "./valuation";

const base: ValuationInputs = {
  price: 100, currency: "USD", financialCurrency: "USD", sector: "Technology", sharesOutstanding: 1_000, freeCashFlow: 60_000,
  revenueGrowth: 0.1, earningsGrowth: 0.12, epsTrailing: 6, epsForward: 6.6, bookValuePerShare: 20, roe: 0.25, beta: 1.1, targetMean: 130,
};

describe("dcfPerShare", () => {
  it("values a flat 100 cash flow at a 10% rate as a 1000 perpetuity", () => {
    // growth 0 and terminal 0 means a level stream, worth 100 / 0.10 = 1000 in total.
    expect(dcfPerShare(100, 10, { growth: 0, discount: 0.1, terminal: 0 })).toBeCloseTo(100, 6);
  });
  it("falls as the discount rate rises and rises with growth", () => {
    const a = { growth: 0.08, discount: 0.09, terminal: 0.025 };
    const v = dcfPerShare(100, 10, a)!;
    expect(dcfPerShare(100, 10, { ...a, discount: 0.11 })!).toBeLessThan(v);
    expect(dcfPerShare(100, 10, { ...a, growth: 0.12 })!).toBeGreaterThan(v);
  });
  it("refuses unusable inputs", () => {
    expect(dcfPerShare(-5, 10, { growth: 0.05, discount: 0.1, terminal: 0.02 })).toBeNull();
    expect(dcfPerShare(100, 0, { growth: 0.05, discount: 0.1, terminal: 0.02 })).toBeNull();
    expect(dcfPerShare(100, 10, { growth: 0.05, discount: 0.03, terminal: 0.025 })).toBeNull();
  });
});

describe("scenarios, sensitivity, reverse DCF", () => {
  const a = { growth: 0.08, discount: 0.09, terminal: 0.025 };
  it("orders bear < base < bull", () => {
    const s = scenarioAssumptions(a);
    const [bear, mid, bull] = [s.bear, s.base, s.bull].map((x) => dcfPerShare(100, 10, x)!);
    expect(bear).toBeLessThan(mid);
    expect(mid).toBeLessThan(bull);
  });
  it("has a centre cell equal to the base value and values that fall down the discount axis", () => {
    const g = sensitivityGrid(100, 10, a);
    expect(g.cells[2][2]).toBeCloseTo(dcfPerShare(100, 10, a)!, 8);
    for (let c = 0; c < 5; c++) expect(g.cells[0][c]!).toBeGreaterThan(g.cells[4][c]!);
  });
  it("recovers the growth rate that produced a price", () => {
    const price = dcfPerShare(100, 10, { ...a, growth: 0.12 })!;
    expect(impliedGrowth(100, 10, price, a)!).toBeCloseTo(0.12, 4);
    expect(impliedGrowth(100, 10, 1e9, a)).toBeNull();
  });
});

describe("valuate", () => {
  it("combines several methods into a range around the median", () => {
    const r = valuate(base);
    expect(r.methods.map((m) => m.id).sort()).toEqual(["dcf", "graham", "pe"]);
    expect(r.fair!.low).toBeLessThan(r.fair!.base);
    expect(r.fair!.base).toBeLessThan(r.fair!.high);
    expect(r.dcf!.projection).toHaveLength(10);
    expect(r.analystTarget).toBe(130);
  });
  it("labels the gap between fair value and price", () => {
    const cheap = valuate({ ...base, price: 10 });
    expect(cheap.verdict).toBe("Significantly undervalued");
    const dear = valuate({ ...base, price: 100_000 });
    expect(dear.verdict).toBe("Significantly overvalued");
  });
  it("skips the DCF for negative cash flow and for mixed currencies, saying why", () => {
    expect(valuate({ ...base, freeCashFlow: -10 }).skipped.find((s) => s.id === "dcf")?.reason).toMatch(/negative/);
    const mixed = valuate({ ...base, financialCurrency: "TWD" });
    expect(mixed.skipped.find((s) => s.id === "dcf")?.reason).toMatch(/currencies/);
    expect(mixed.methods).toHaveLength(0);
    expect(mixed.verdict).toBeNull();
  });
  it("uses book-value methods for banks instead of a DCF", () => {
    const bank = valuate({ ...base, sector: "Financial Services", bookValuePerShare: 50, roe: 0.15, price: 60 });
    expect(bank.methods.map((m) => m.id)).toContain("pb");
    expect(bank.methods.map((m) => m.id)).not.toContain("dcf");
  });
  it("uses a higher discount rate and terminal growth for rupee stocks", () => {
    const usd = defaultAssumptions(base);
    const inr = defaultAssumptions({ ...base, currency: "INR", financialCurrency: "INR" });
    expect(inr.discount).toBeGreaterThan(usd.discount);
    expect(inr.terminal).toBeGreaterThan(usd.terminal);
  });
});
