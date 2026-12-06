import { describe, expect, it } from "vitest";
import { dataDelayMinutes } from "./market/catalog";
import { RANGES, RANGE_ORDER } from "./market/types";
import { detectSymbols } from "./chatContext";
import { simulatedRangeCandles } from "./market/simulated";

describe("exchange data delays", () => {
  it("labels delayed feeds and real-time ones correctly", () => {
    expect(dataDelayMinutes("AAPL")).toBe(0);
    expect(dataDelayMinutes("BTC-USD")).toBe(0);
    expect(dataDelayMinutes("EURUSD=X")).toBe(0);
    expect(dataDelayMinutes("GC=F")).toBe(10);
    expect(dataDelayMinutes("RELIANCE.NS")).toBe(15);
    expect(dataDelayMinutes("7203.T")).toBe(20);
    expect(dataDelayMinutes("^GSPC")).toBe(0);
    expect(dataDelayMinutes("^NSEI")).toBe(15);
  });
});

describe("chart ranges", () => {
  it("every range's default interval is one it allows", () => {
    for (const id of RANGE_ORDER) expect(RANGES[id].intervals).toContain(RANGES[id].defaultTf);
  });
  it("simulated 1D data covers about a day and never less than two bars", () => {
    const c = simulatedRangeCandles("AAPL", "5m", "1D", 1_700_000_000_000);
    expect(c.length).toBeGreaterThanOrEqual(2);
    expect(c[c.length - 1].time - c[0].time).toBeLessThanOrEqual(86_400);
  });
});

describe("assistant symbol detection", () => {
  it("finds catalog tickers, names and the open page", () => {
    expect(detectSymbols("Should I buy NVDA or AMD?", null, [])).toEqual(["NVDA", "AMD"]);
    expect(detectSymbols("what about apple?", null, [])).toContain("AAPL");
    expect(detectSymbols("is it a good time to buy this", "TSLA", [])).toEqual(["TSLA"]);
    expect(detectSymbols("I think AI will help", null, [])).toEqual([]);
  });
});
