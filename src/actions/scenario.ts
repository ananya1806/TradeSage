"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { scenarioResults } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { findScenario, replayScenario, type ScenarioReport } from "@/lib/scenarios";
import { coversScenario, loadScenarioData } from "@/lib/scenarioData";
import { alignCloses } from "@/lib/scenarios";
import { getHistoryRange, inferType, normalizeSymbol } from "@/lib/market";
import { coachSummary } from "@/lib/ai";
import { logActivity } from "@/lib/activity";

const tradesSchema = z
  .array(z.object({ day: z.number().int().min(0).max(10_000), symbol: z.string().max(20), side: z.enum(["buy", "sell"]), quantity: z.number().positive().max(1e9) }))
  .max(2000);

export type SubmitResult = { error?: string; report?: Pick<ScenarioReport, "finalValue" | "returnPct" | "benchmarkPct" | "maxDrawdownPct" | "trades" | "cashDaysPct" | "notes">; summary?: string };

/** Scores a finished run by replaying the trades on the server; the client's own numbers are never trusted. */
export async function submitScenarioAction(scenarioId: string, rawTrades: unknown, rawExtras: unknown = []): Promise<SubmitResult> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  const s = findScenario(scenarioId);
  const parsed = tradesSchema.safeParse(rawTrades);
  if (!s || !parsed.success) return { error: "Invalid submission." };
  const data = await loadScenarioData(s);
  // Companies the player searched for are loaded again here, so their prices can't be made up client-side.
  const extraList = z.array(z.string().max(20)).max(12).safeParse(rawExtras);
  const extras = [...new Set((extraList.success ? extraList.data : []).map((x) => normalizeSymbol(x)).filter((x): x is string => !!x && !s.symbols.some((p) => p.symbol === x)))];
  const closes = { ...data.closes };
  const symbols = [...s.symbols];
  await Promise.all(
    extras.map(async (sym) => {
      const { candles, source } = await getHistoryRange(sym, s.from, s.to);
      if (source !== "live" || !coversScenario(candles, data.days)) return;
      closes[sym] = alignCloses(data.days, { [sym]: candles })[sym];
      symbols.push({ symbol: sym, name: sym, fractional: inferType(sym) === "CRYPTO" });
    }),
  );
  const report = replayScenario({ ...s, symbols }, closes, data.days.length, parsed.data);
  const db = await getDb();
  await db.insert(scenarioResults).values({ userId: user.id, scenario: s.id, returnPct: report.returnPct, benchmarkPct: report.benchmarkPct, maxDrawdownPct: report.maxDrawdownPct, trades: report.trades });
  await logActivity(db, { userId: user.id, action: "scenario.finished", detail: { scenario: s.id, returnPct: report.returnPct, trades: report.trades } });
  const ai = await coachSummary(
    report.notes.map((n) => ({ tone: "warn", title: "Scenario observation", detail: n })),
    `Historical scenario "${s.title}" (${s.period}). Player return ${report.returnPct.toFixed(1)}% vs benchmark ${report.benchmarkPct.toFixed(1)}%, max drawdown ${report.maxDrawdownPct.toFixed(1)}%, ${report.trades} trades.`,
  );
  revalidatePath(`/time-travel/${s.id}`);
  const { finalValue, returnPct, benchmarkPct, maxDrawdownPct, trades, cashDaysPct, notes } = report;
  return { report: { finalValue, returnPct, benchmarkPct, maxDrawdownPct, trades, cashDaysPct, notes }, summary: ai.text };
}
