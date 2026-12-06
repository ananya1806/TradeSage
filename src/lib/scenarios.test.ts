import { describe, expect, it } from "vitest";
import { alignCloses, replayScenario, SCENARIOS } from "./scenarios";

const s = SCENARIOS[0];
const days = [0, 1, 2, 3].map((d) => (18000 + d) * 86400);
const closes = alignCloses(days, {
  SPY: days.map((t, i) => ({ time: t, open: 0, high: 0, low: 0, close: [100, 80, 70, 110][i], volume: 0 })),
  AAPL: [{ time: days[0], open: 0, high: 0, low: 0, close: 50, volume: 0 }, { time: days[2], open: 0, high: 0, low: 0, close: 40, volume: 0 }],
});

describe("time-travel replay", () => {
  it("carries prices over missing days", () => {
    expect(closes.AAPL).toEqual([50, 50, 40, 40]);
  });
  it("fills at the day's close and scores against the benchmark", () => {
    const r = replayScenario(s, closes, 4, [{ day: 2, symbol: "SPY", side: "buy", quantity: 1000 }]);
    expect(r.finalValue).toBe(100_000 - 70_000 + 110_000);
    expect(r.returnPct).toBeCloseTo(40);
    expect(r.benchmarkPct).toBeCloseTo(10);
    expect(r.notes.some((n) => n.includes("deep drawdown"))).toBe(true);
  });
  it("ignores tampered or impossible trades", () => {
    const r = replayScenario(s, closes, 4, [
      { day: 0, symbol: "SPY", side: "buy", quantity: 5000 }, // can't afford
      { day: 1, symbol: "SPY", side: "sell", quantity: 1 }, // shorting
      { day: 1, symbol: "TSLA", side: "buy", quantity: 1 }, // not in scenario
      { day: 1, symbol: "SPY", side: "buy", quantity: 1.5 }, // fractional share
    ]);
    expect(r.trades).toBe(0);
    expect(r.finalValue).toBe(100_000);
  });
});
