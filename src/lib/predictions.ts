import { and, count, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { predictions } from "@/db/schema";
import { SymbolError, getDailyCandles, getQuote, normalizeSymbol } from "./market";
import { predict, evaluateOutcome, type Prediction } from "./predict";
import { analyzeStock, type Analysis } from "./ai";
import { getHeadlines } from "./news";
import { logActivity } from "./activity";
import { LIMITS } from "./limits";

export const PREDICTION_HORIZON_DAYS = 5;
const DAY_MS = 86_400_000;

export class PredictionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PredictionError";
  }
}

export type GeneratedPrediction = {
  id: string;
  symbol: string;
  name: string;
  prediction: Prediction;
  analysis: Analysis;
  headlines: string[];
};

/** Generates a quant prediction plus AI commentary and stores it for later accuracy tracking. */
export async function generatePrediction(db: Db, userId: string, rawSymbol: string): Promise<GeneratedPrediction> {
  const symbol = normalizeSymbol(rawSymbol);
  if (!symbol) throw new PredictionError("Enter a valid ticker symbol.");

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const [{ n }] = await db
    .select({ n: count() })
    .from(predictions)
    .where(and(eq(predictions.userId, userId), gte(predictions.createdAt, startOfDay)));
  if (n >= LIMITS.aiPredictionsPerDay) {
    throw new PredictionError(`You can generate ${LIMITS.aiPredictionsPerDay} predictions per day. Try again tomorrow.`);
  }

  // Only instruments the data source recognises can be predicted.
  let history: Awaited<ReturnType<typeof getDailyCandles>>;
  try {
    history = await getDailyCandles(symbol, 400);
  } catch (e) {
    if (e instanceof SymbolError) throw new PredictionError(e.message);
    throw e;
  }
  const { candles, source } = history;
  const quant = predict(candles, PREDICTION_HORIZON_DAYS);
  if (!quant) throw new PredictionError("Not enough price history to make a prediction yet.");

  const quote = await getQuote(symbol);
  const info = { name: quote.name };
  const headlines = (await getHeadlines(symbol, info.name, 5)).map((h) => h.title);
  const analysis = await analyzeStock({
    symbol,
    name: info.name,
    price: quote.price,
    currency: quote.currency,
    changePct: quote.changePct,
    prediction: quant,
    headlines,
  });

  const resolveAt = new Date(Date.now() + PREDICTION_HORIZON_DAYS * DAY_MS);
  const [row] = await db
    .insert(predictions)
    .values({
      userId,
      symbol,
      direction: quant.direction,
      basePrice: quant.basePrice,
      targetPrice: quant.targetPrice,
      confidence: quant.confidence,
      horizonDays: PREDICTION_HORIZON_DAYS,
      rationale: `${analysis.summary}\n\n${quant.reasons.join(" ")}`,
      model: `${quant.model}+${analysis.model}`,
      resolveAt,
    })
    .returning({ id: predictions.id });

  await logActivity(db, {
    userId,
    action: "prediction.created",
    detail: { symbol, direction: quant.direction, confidence: quant.confidence, dataSource: source },
  });

  return { id: row.id, symbol, name: info.name, prediction: quant, analysis, headlines };
}

/** Marks predictions whose horizon has passed as hit or miss, using the realised close. */
export async function resolveDuePredictions(db: Db): Promise<number> {
  const due = await db
    .select()
    .from(predictions)
    .where(and(isNull(predictions.outcome), lte(predictions.resolveAt, new Date())))
    .limit(50);

  let resolved = 0;
  for (const p of due) {
    let candles: Awaited<ReturnType<typeof getDailyCandles>>["candles"];
    try {
      ({ candles } = await getDailyCandles(p.symbol, 120));
    } catch (e) {
      if (e instanceof SymbolError) continue;
      throw e;
    }
    const target = p.resolveAt.getTime() / 1000;
    const close = candles.find((c) => c.time >= target - DAY_MS / 1000);
    if (!close) continue;
    const outcome = evaluateOutcome(p.direction, p.basePrice, close.close);
    await db
      .update(predictions)
      .set({ resolvedPrice: close.close, outcome })
      .where(eq(predictions.id, p.id));
    resolved++;
  }
  return resolved;
}

export async function getPredictionStats(db: Db, userId: string | null) {
  const where = userId ? eq(predictions.userId, userId) : undefined;
  const [row] = await db
    .select({
      total: count(),
      resolved: sql<number>`count(${predictions.outcome})::int`,
      hits: sql<number>`count(*) filter (where ${predictions.outcome} = 'hit')::int`,
    })
    .from(predictions)
    .where(where);
  const resolved = Number(row?.resolved ?? 0);
  const hits = Number(row?.hits ?? 0);
  return {
    total: Number(row?.total ?? 0),
    resolved,
    hits,
    accuracyPct: resolved ? (hits / resolved) * 100 : null,
  };
}

export async function listPredictions(db: Db, userId: string, limit = 50) {
  return db
    .select()
    .from(predictions)
    .where(eq(predictions.userId, userId))
    .orderBy(desc(predictions.createdAt))
    .limit(limit);
}
