import type { Db } from "@/db";
import { countQuery, newId, nowIso, putItem, queryAll, row, scanAll, updateItem } from "@/db/dynamo";
import type { PredictionRow } from "@/db/rows";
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
  const n = await countQuery(db, "predictions", "#u = :u", {
    FilterExpression: "#c >= :since",
    ExpressionAttributeNames: { "#u": "userId", "#c": "createdAt" },
    values: { ":u": userId, ":since": startOfDay.toISOString() },
  });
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
  const id = newId();
  await putItem(db, "predictions", {
      id,
      createdAt: nowIso(),
      resolvedPrice: null,
      outcome: null,
      // Present until resolved, so the pending index lists only unresolved predictions.
      pending: "1",
      userId,
      symbol,
      direction: quant.direction,
      basePrice: quant.basePrice,
      targetPrice: quant.targetPrice,
      confidence: quant.confidence,
      horizonDays: PREDICTION_HORIZON_DAYS,
      rationale: `${analysis.summary}\n\n${quant.reasons.join(" ")}`,
      model: `${quant.model}+${analysis.model}`,
      resolveAt: resolveAt.toISOString(),
    });

  await logActivity(db, {
    userId,
    action: "prediction.created",
    detail: { symbol, direction: quant.direction, confidence: quant.confidence, dataSource: source },
  });

  return { id, symbol, name: info.name, prediction: quant, analysis, headlines };
}

/** Marks predictions whose horizon has passed as hit or miss, using the realised close. */
export async function resolveDuePredictions(db: Db): Promise<number> {
  const due = (
    await queryAll(db, "predictions", "#p = :p AND #r <= :now", {
      IndexName: "pending-by-due",
      ExpressionAttributeNames: { "#p": "pending", "#r": "resolveAt" },
      values: { ":p": "1", ":now": nowIso() },
      max: 50,
    })
  ).map((i) => row<PredictionRow>(i));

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
    await updateItem(db, "predictions", { userId: p.userId, id: p.id }, { set: { resolvedPrice: close.close, outcome }, remove: ["pending"] });
    resolved++;
  }
  return resolved;
}

export async function getPredictionStats(db: Db, userId: string | null) {
  // Platform-wide stats scan the table; fine at this scale, and only the outcome is read.
  const opts = { ProjectionExpression: "#o", ExpressionAttributeNames: { "#o": "outcome" } };
  const items = userId
    ? await queryAll<{ outcome: string | null }>(db, "predictions", "#u = :u", { ...opts, ExpressionAttributeNames: { ...opts.ExpressionAttributeNames, "#u": "userId" }, values: { ":u": userId } })
    : await scanAll<{ outcome: string | null }>(db, "predictions", opts);
  const resolved = items.filter((i) => i.outcome != null).length;
  const hits = items.filter((i) => i.outcome === "hit").length;
  return {
    total: items.length,
    resolved,
    hits,
    accuracyPct: resolved ? (hits / resolved) * 100 : null,
  };
}

export async function listPredictions(db: Db, userId: string, limit = 50): Promise<PredictionRow[]> {
  const items = await queryAll(db, "predictions", "#u = :u", { ExpressionAttributeNames: { "#u": "userId" }, values: { ":u": userId }, ConsistentRead: true });
  return items
    .map((i) => row<PredictionRow>(i))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, limit);
}
