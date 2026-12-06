"use server";

import { z } from "zod";
import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { countActionsToday, logActivity } from "@/lib/activity";
import { horizonNarrative, type HorizonNarrative } from "@/lib/ai";
import { analyzeHorizon } from "@/lib/analysis";
import { LIMITS } from "@/lib/limits";
import { SymbolError, getCandles, getQuote, normalizeSymbol } from "@/lib/market";
import { getFundamentals } from "@/lib/market/fundamentals";
import { getHeadlines } from "@/lib/news";

export type NarrativeState = { error?: string; narrative?: HorizonNarrative; days?: number } | null;

const input = z.object({ symbol: z.string().max(32), days: z.coerce.number().min(1).max(1825), label: z.string().max(40) });

/** AI commentary for one horizon. The numbers are recomputed here from server data, never taken from the browser. */
export async function horizonNarrativeAction(_: NarrativeState, formData: FormData): Promise<NarrativeState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  const parsed = input.safeParse(Object.fromEntries(formData));
  const symbol = parsed.success ? normalizeSymbol(parsed.data.symbol) : null;
  if (!parsed.success || !symbol) return { error: "Pick a horizon first." };
  const db = await getDb();
  if ((await countActionsToday(db, user.id, "ai.analysis")) >= LIMITS.aiAnalysesPerDay) {
    return { error: `You can run ${LIMITS.aiAnalysesPerDay} AI analyses per day. The statistics above still update without limits.` };
  }

  const { days, label } = parsed.data;
  let quote: Awaited<ReturnType<typeof getQuote>>;
  try {
    quote = await getQuote(symbol);
  } catch (e) {
    if (e instanceof SymbolError) return { error: e.message };
    throw e;
  }
  const [daily, levelBars, fundamentals] = await Promise.all([
    getCandles(symbol, "1D"),
    days <= 2 ? getCandles(symbol, "15m") : days > 120 ? getCandles(symbol, "1W") : Promise.resolve(null),
    getFundamentals(symbol),
  ]);
  const headlines = await getHeadlines(symbol, quote.name, 6);
  const a = analyzeHorizon(daily.candles, levelBars?.candles ?? daily.candles, quote.price, days, 1, quote.type === "CRYPTO");
  if (!a) return { error: "Not enough price history to analyse this symbol." };

  const pct = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(1)}%`;
  const px = (x: number) => x.toPrecision(6);
  const context = [
    `${quote.name} (${symbol}), ${quote.type}, price ${px(quote.price)} ${quote.currency}, today ${pct(quote.changePct)}. Horizon: ${label} (${days} calendar days).`,
    `Model: annual volatility ${a.volAnnualPct.toFixed(0)}%, shrunk drift ${a.driftAnnualPct.toFixed(1)}%/yr, probability of finishing higher ${(a.probUp * 100).toFixed(0)}%.`,
    `68% range ${px(a.range68[0])} to ${px(a.range68[1])}; 95% range ${px(a.range95[0])} to ${px(a.range95[1])}.`,
    `Scenarios: ${a.scenarios.map((s) => `${s.label} ${px(s.price)} (${pct(s.pct)})`).join("; ")}.`,
    `Technicals: ${a.signals.rating}, RSI ${a.signals.rsi.toFixed(0)}, ${pct(a.signals.trendPct)} vs 50-day average, 20-day momentum ${pct(a.signals.momentumPct)}, ATR ${a.signals.atrPct.toFixed(1)}% of price.`,
    `Support: ${a.levels.supports.map((l) => px(l.price)).join(", ") || "none nearby"}. Resistance: ${a.levels.resistances.map((l) => px(l.price)).join(", ") || "none nearby"}.`,
    a.targets.length ? `Chance of touching levels within the horizon: ${a.targets.map((t) => `${t.label} ${px(t.price)} ${(t.touch * 100).toFixed(0)}%`).join("; ")}.` : "",
    fundamentals?.stats.length ? `Fundamentals: ${fundamentals.stats.slice(0, 14).map((s) => `${s.label} ${s.kind === "pct" ? `${s.value!.toFixed(1)}%` : s.kind === "ratio" ? s.value!.toFixed(2) : s.value!.toExponential(2)}`).join(", ")}.` : "Fundamentals unavailable.",
    fundamentals?.profile.sector ? `Sector ${fundamentals.profile.sector} / ${fundamentals.profile.industry ?? ""}.` : "",
    fundamentals?.holders ? `Shareholding: insiders/promoters ${fundamentals.holders.promotersPct?.toFixed(1) ?? "?"}%, institutions ${fundamentals.holders.institutionsPct?.toFixed(1) ?? "?"}%, public ${fundamentals.holders.publicPct?.toFixed(1) ?? "?"}%.` : "",
    fundamentals?.analyst ? `Analyst consensus ${fundamentals.analyst.recommendation}${fundamentals.analyst.targetMean ? `, mean target ${px(fundamentals.analyst.targetMean)}` : ""}.` : "",
    headlines.length ? `Headlines:\n- ${headlines.map((h) => h.title).join("\n- ")}` : "No recent headlines.",
  ]
    .filter(Boolean)
    .join("\n");

  const s1 = a.levels.supports[0]?.price;
  const r1 = a.levels.resistances[0]?.price;
  const narrative = await horizonNarrative(context, {
    verdict: a.stance,
    summary: `Over ${label.toLowerCase()}, the model gives ${symbol} a ${(a.probUp * 100).toFixed(0)}% chance of finishing higher, with a typical range of ${px(a.range68[0])} to ${px(a.range68[1])} ${quote.currency}. ${a.reasons[1] ?? ""}`,
    drivers: a.reasons.slice(0, 4),
    risks: [
      `A 95% band of ${px(a.range95[0])} to ${px(a.range95[1])} means a ${pct((a.range95[0] / a.price - 1) * 100)} move is possible.`,
      headlines.length ? "News flow can move the price faster than technical signals react." : "No recent news was found, so surprises are harder to anticipate.",
    ],
    plan: s1 && r1 ? `Example: risk a stop just below support ${px(s1)} and take profit near resistance ${px(r1)}; size so the stop loses no more than 1–2% of the account.` : "Example: size positions so a move to the edge of the 68% range costs no more than 1–2% of the account.",
  });
  await logActivity(db, { userId: user.id, actorId: user.id, action: "ai.analysis", detail: { symbol, days } });
  return { narrative, days };
}
