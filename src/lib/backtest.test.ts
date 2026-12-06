import { describe, expect, it } from "vitest";
import { backtest, strategySignal, STRATEGIES } from "./backtest";
import { simulatedCandles } from "./market/simulated";

const bar = (i: number, o: number, c: number) => ({ time: i * 86400, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c, volume: 1 });

describe("backtest", () => {
  it("executes signals on the next bar's open (no look-ahead) and charges fees", () => {
    const candles = [bar(0, 100, 100), bar(1, 110, 120), bar(2, 130, 140), bar(3, 150, 150)];
    const r = backtest(candles, [1, 1, 0, 0], { capital: 1000, feeBps: 0 });
    // buy at bar1 open 110, sell at bar3 open 150
    expect(r.trades).toEqual([{ entryTime: 86400, entryPrice: 110, exitTime: 3 * 86400, exitPrice: 150, returnPct: (150 / 110 - 1) * 100, open: false }]);
    expect(r.metrics.totalReturnPct).toBeCloseTo((150 / 110 - 1) * 100);
    const withFees = backtest(candles, [1, 1, 0, 0], { capital: 1000, feeBps: 10 });
    expect(withFees.metrics.totalReturnPct).toBeLessThan(r.metrics.totalReturnPct);
  });
  it("matches buy and hold when always long", () => {
    const candles = [bar(0, 100, 100), bar(1, 100, 120), bar(2, 120, 90)];
    const r = backtest(candles, [1, 1, 1], { capital: 1000, feeBps: 0 });
    expect(r.metrics.totalReturnPct).toBeCloseTo(-10);
    expect(r.trades[0].open).toBe(true);
  });
  it("produces valid signals for every strategy", () => {
    const candles = simulatedCandles("AAPL", "1D", Date.UTC(2026, 0, 1));
    for (const s of STRATEGIES) {
      const params = Object.fromEntries(s.params.map((p) => [p.key, p.default]));
      const sig = strategySignal(s.id, candles, params, "ema(close, 10) - ema(close, 30)");
      expect(sig).toHaveLength(candles.length);
      expect(sig.every((v) => v === 0 || v === 1)).toBe(true);
      const r = backtest(candles, sig);
      expect(Number.isFinite(r.metrics.totalReturnPct)).toBe(true);
    }
  });
});
