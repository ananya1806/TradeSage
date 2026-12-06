"use server";

import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { getPortfolioSeries, getPortfolioSummary } from "@/lib/portfolio";
import { coachCards, loadCoachInputs } from "@/lib/coach";
import { riskMetrics } from "@/lib/risk";
import { coachSummary } from "@/lib/ai";
import { getCandles } from "@/lib/market";
import type { FormState } from "./types";

export async function coachSummaryAction(_: FormState): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  const db = await getDb();
  const [summary, series, inputs, spy] = await Promise.all([
    getPortfolioSummary(db, user.id),
    getPortfolioSeries(db, user.id, 365),
    loadCoachInputs(db, user.id),
    getCandles("SPY", "1D"),
  ]);
  const risk = riskMetrics(series, spy.candles);
  const cards = coachCards(summary, inputs.recent, inputs.openSince, risk);
  const context = `Account value ${(summary.equityCents / 100).toFixed(0)} ${summary.currency}, total return ${summary.totalReturnPct.toFixed(1)}%, ${summary.holdings.length} positions, ${inputs.recent.length} trades in 6 months.`;
  const r = await coachSummary(cards, context);
  return { ok: r.text };
}
