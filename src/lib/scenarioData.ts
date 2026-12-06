import { getHistoryRange } from "./market";
import type { Candle } from "./market/types";
import { alignCloses, type Scenario } from "./scenarios";

export type ScenarioData = { days: number[]; closes: Record<string, number[]>; candles: Record<string, Candle[]>; source: "live" | "simulated" };

/** A symbol can only be traded in a scenario if it already had prices when the scenario began. */
export function coversScenario(candles: Candle[], days: number[]): boolean {
  return candles.length >= 5 && !!days.length && candles[0].time <= days[0] + 10 * 86_400 && candles[candles.length - 1].time >= days[days.length - 1] - 10 * 86_400;
}

/** All price history a scenario needs, aligned to the benchmark's trading days. */
export async function loadScenarioData(s: Scenario): Promise<ScenarioData> {
  const symbols = [...new Set([s.benchmark.symbol, ...s.symbols.map((x) => x.symbol)])];
  const results = await Promise.all(symbols.map(async (sym) => [sym, await getHistoryRange(sym, s.from, s.to)] as const));
  const candles = Object.fromEntries(results.map(([sym, r]) => [sym, r.candles]));
  const days = candles[s.benchmark.symbol].map((c) => c.time);
  const source = results.every(([, r]) => r.source === "live") ? "live" : "simulated";
  return { days, closes: alignCloses(days, candles), candles, source };
}
