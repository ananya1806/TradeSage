import { describe, expect, it } from "vitest";
import * as ta from "./indicators";
import { INDICATORS, defaultParams } from "./indicatorRegistry";
import { runFormula, validateFormula } from "./formula";
import { simulatedCandles } from "./market/simulated";

const bars = (() => {
  const c = simulatedCandles("AAPL", "1D", Date.UTC(2026, 0, 1));
  return { time: c.map((x) => x.time), open: c.map((x) => x.open), high: c.map((x) => x.high), low: c.map((x) => x.low), close: c.map((x) => x.close), volume: c.map((x) => x.volume) };
})();
const last = (s: number[]) => s[s.length - 1];

describe("indicators", () => {
  it("computes SMA and EMA correctly", () => {
    expect(ta.sma([1, 2, 3, 4, 5], 3).slice(2)).toEqual([2, 3, 4]);
    const e = ta.ema([1, 2, 3, 4, 5], 3);
    expect(e[2]).toBe(2);
    expect(e[3]).toBe(3);
  });
  it("keeps RSI, Stochastic and MFI within 0..100", () => {
    for (const s of [ta.rsi(bars.close, 14), ta.stoch(bars.high, bars.low, bars.close).k, ta.mfi(bars.high, bars.low, bars.close, bars.volume)]) {
      const v = s.filter(Number.isFinite);
      expect(v.length).toBeGreaterThan(100);
      expect(Math.min(...v)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...v)).toBeLessThanOrEqual(100);
    }
  });
  it("orders Bollinger bands and keeps MACD histogram = macd - signal", () => {
    const bb = ta.bollinger(bars.close, 20, 2);
    expect(last(bb.upper)).toBeGreaterThan(last(bb.mid));
    expect(last(bb.mid)).toBeGreaterThan(last(bb.lower));
    const m = ta.macd(bars.close);
    expect(last(m.hist)).toBeCloseTo(last(m.macd) - last(m.signal));
  });
  it("produces finite output for every registered indicator", () => {
    for (const def of INDICATORS) {
      const out = def.compute(bars, defaultParams(def));
      for (const o of def.outputs) expect(Number.isFinite(last(out[o.key])), `${def.id}.${o.key}`).toBe(true);
    }
  });
});

describe("formula language", () => {
  it("matches the built-in indicators", () => {
    const [p] = runFormula("ema(close, 21)", bars);
    expect(last(p.values)).toBeCloseTo(last(ta.ema(bars.close, 21)));
  });
  it("supports variables, plots, labels, ternaries and history refs", () => {
    const plots = runFormula('fast = ema(close, 9); slow = ema(close, 21)\nplot(fast - slow, "Spread")\nclose > close[1] ? 1 : -1', bars);
    expect(plots.map((p) => p.label)).toEqual(["Spread", "Plot 2"]);
    expect(last(plots[0].values)).toBeCloseTo(last(ta.ema(bars.close, 9)) - last(ta.ema(bars.close, 21)));
    expect([1, -1]).toContain(last(plots[1].values));
  });
  it("rejects unknown names and code-injection attempts", () => {
    expect(validateFormula("constructor")).toMatch(/Unknown name/);
    expect(validateFormula("eval(1)")).toMatch(/Unknown function/);
    expect(validateFormula("sma(close)")).toMatch(/takes 2/);
    expect(validateFormula("x = 1\nx + y")).toMatch(/Unknown name "y"/);
    expect(() => runFormula("constructor", bars)).toThrow(/Unknown name/);
    expect(() => runFormula("process.exit(1)", bars)).toThrow();
    expect(() => runFormula("eval(1)", bars)).toThrow(/Unknown function/);
    expect(validateFormula("sma(close")).toMatch(/Expected/);
    expect(validateFormula("close = 1")).toMatch(/built-in/);
    expect(validateFormula("x".repeat(3000))).toMatch(/longer/);
  });
});
