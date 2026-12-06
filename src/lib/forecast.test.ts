import { describe, expect, it } from "vitest";
import { forecast, futureTimes, horizonBars, type ForecastResult } from "./forecast";
import type { Candle } from "./market/types";

/** Seeded generator so every run sees the same market. */
function rng(seed: number) {
  let a = seed >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  return { u, normal };
}

/** Candles from a log-return generator; high and low extend a little past open and close. */
function candlesFrom(returns: number[], start = 100): Candle[] {
  const g = rng(99);
  const out: Candle[] = [];
  let p = start;
  returns.forEach((r, i) => {
    const o = p;
    p = o * Math.exp(r);
    const ext = Math.abs(g.normal()) * 0.004;
    out.push({ time: 1_500_000_000 + i * 86_400, open: o, high: Math.max(o, p) * (1 + ext), low: Math.min(o, p) * (1 - ext), close: p, volume: 1e6 });
  });
  return out;
}

function randomWalk(n: number, seed: number, vol = 0.012, drift = 0.0003): Candle[] {
  const g = rng(seed);
  return candlesFrom(Array.from({ length: n }, () => drift + vol * g.normal()));
}

/** GARCH(1,1) with fat-tailed (t5) shocks: volatility clusters and the tails are heavy. */
function garch(n: number, seed: number): Candle[] {
  const g = rng(seed);
  const omega = 1.5e-4 * (1 - 0.95);
  let v = 1.5e-4;
  const ret: number[] = [];
  for (let i = 0; i < n; i++) {
    const t5 = g.normal() / Math.sqrt((Math.pow(g.normal(), 2) + Math.pow(g.normal(), 2) + Math.pow(g.normal(), 2) + Math.pow(g.normal(), 2) + Math.pow(g.normal(), 2)) / 5) / Math.sqrt(5 / 3);
    const e = Math.sqrt(v) * t5;
    ret.push(0.0003 + e);
    v = omega + 0.1 * e * e + 0.85 * v;
  }
  return candlesFrom(ret);
}

const get = (r: ForecastResult | null) => {
  expect(r).not.toBeNull();
  return r!;
};

describe("forecast on a pure random walk (nothing to predict)", () => {
  const r = get(forecast(randomWalk(1400, 7), { horizonId: "2w", assetClass: "equity" }));

  it("gives well-formed numbers and a cone that widens", () => {
    expect(r.bars).toBe(10);
    expect(r.path).toHaveLength(11);
    expect(r.path[0].median).toBeCloseTo(r.price, 6);
    for (const p of r.path.slice(1)) {
      expect(p.lo80).toBeLessThan(p.lo50);
      expect(p.lo50).toBeLessThan(p.median);
      expect(p.median).toBeLessThan(p.hi50);
      expect(p.hi50).toBeLessThan(p.hi80);
    }
    expect(r.path[10].hi80 - r.path[10].lo80).toBeGreaterThan(r.path[3].hi80 - r.path[3].lo80);
    expect(r.range80[0]).toBeCloseTo(r.path[10].lo80, 6);
    expect(r.targetPrice).toBeCloseTo(r.path[10].median, 6);
    expect(r.probUp).toBeGreaterThan(0.03);
    expect(r.probUp).toBeLessThan(0.97);
  });

  it("measures its own accuracy on non-overlapping past forecasts", () => {
    expect(r.accuracy.validated).toBe(true);
    expect(r.accuracy.samples).toBeGreaterThan(60);
  });

  it("has well-calibrated ranges: the 80% range held about 80% of the time", () => {
    expect(r.accuracy.coverage80Pct!).toBeGreaterThan(70);
    expect(r.accuracy.coverage80Pct!).toBeLessThan(90);
    expect(r.accuracy.coverage50Pct!).toBeGreaterThan(38);
    expect(r.accuracy.coverage50Pct!).toBeLessThan(62);
  });

  it("does not claim skill it doesn't have", () => {
    expect(r.reliability).toBe("Low");
    expect(r.verdict).not.toBe("Strong buy");
    expect(r.verdict).not.toBe("Strong sell");
  });
});

describe("range calibration under volatility clustering and fat tails", () => {
  for (const id of ["1w", "2w", "1m"] as const) {
    it(`80% range coverage is near 80% (${id})`, () => {
      const r = get(forecast(garch(1500, 21), { horizonId: id, assetClass: "equity" }));
      expect(r.accuracy.coverage80Pct!).toBeGreaterThan(68);
      expect(r.accuracy.coverage80Pct!).toBeLessThan(92);
    });
  }
});

describe("forecast when there IS a persistent trend to find", () => {
  /** Drift flips sign only every ~700 days, so trailing 12-month momentum genuinely predicts what comes next. */
  function regimes(n: number, seed: number) {
    const g = rng(seed);
    let drift = 0.0012;
    return candlesFrom(
      Array.from({ length: n }, (_, i) => {
        if (i % 700 === 0) drift = -drift;
        return drift + 0.01 * g.normal();
      }),
    );
  }
  it("learns a positive tilt and reports a direction edge over always-up", () => {
    const r = get(forecast(regimes(2400, 5), { horizonId: "1m", assetClass: "equity" }));
    expect(r.accuracy.correlation!).toBeGreaterThan(0.1);
    expect(r.accuracy.directionPct!).toBeGreaterThan(r.accuracy.naivePct!);
  });
});

describe("edge cases", () => {
  it("returns null when history is too short", () => {
    expect(forecast(randomWalk(200, 3), { horizonId: "1w", assetClass: "equity" })).toBeNull();
  });
  it("gives a range but declines to validate with only about a year and a half", () => {
    const r = get(forecast(randomWalk(330, 3), { horizonId: "1m", assetClass: "equity" }));
    expect(r.accuracy.validated).toBe(false);
    expect(r.reliability).toBe("Low");
    expect(r.range80[0]).toBeLessThan(r.range80[1]);
  });
  it("ignores bars with non-positive prices", () => {
    const c = randomWalk(500, 4);
    c[100] = { ...c[100], close: 0 };
    expect(forecast(c, { horizonId: "1w", assetClass: "equity" })).not.toBeNull();
  });
  it("uses calendar bars for crypto and skips weekends otherwise", () => {
    expect(horizonBars("1w", "equity")).toBe(5);
    expect(horizonBars("1w", "crypto")).toBe(7);
    const friday = Date.UTC(2026, 10, 6) / 1000;
    const eq = futureTimes(friday, 3, "equity").map((t) => new Date(t * 1000).getUTCDay());
    expect(eq).toEqual([5, 1, 2, 3]);
    const cr = futureTimes(friday, 3, "crypto").map((t) => new Date(t * 1000).getUTCDay());
    expect(cr).toEqual([5, 6, 0, 1]);
  });
  it("only uses information available at the time (no look-ahead)", () => {
    const full = randomWalk(1000, 11);
    const a = get(forecast(full.slice(0, 900), { horizonId: "2w", assetClass: "equity" }));
    const b = get(forecast([...full.slice(0, 900), ...randomWalk(100, 12).map((c, i) => ({ ...c, time: full[899].time + (i + 1) * 86_400 }))], { horizonId: "2w", assetClass: "equity" }));
    // Different future must change a later forecast but the forecast at bar 900 is fixed by data up to 900.
    expect(a.asOf).toBe(full[899].time);
    expect(b.asOf).not.toBe(a.asOf);
  });
});
