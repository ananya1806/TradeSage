import type { Prediction } from "./predict";
import { llmChat as chat, llmJson, type ChatTurn } from "./llm";

export type Analysis = {
  summary: string;
  sentiment: "bullish" | "bearish" | "neutral";
  risks: string[];
  model: string;
  generatedByAi: boolean;
};

export type AnalysisInput = {
  symbol: string;
  name: string;
  price: number;
  currency: string;
  changePct: number;
  prediction: Prediction;
  headlines: string[];
};

const DISCLAIMER = "Educational analysis only, not financial advice.";

/**
 * Asks the language model (Amazon Bedrock) for a short structured analysis. With no model configured,
 * or if the call fails, a deterministic rules-based summary is returned instead, so the UI never breaks.
 */
export async function analyzeStock(input: AnalysisInput): Promise<Analysis> {
  const ai = await askModel(input);
  return ai ?? ruleBasedAnalysis(input);
}

async function askModel(input: AnalysisInput): Promise<Analysis | null> {
  const { prediction: p } = input;
  const prompt = [
    `Instrument: ${input.name} (${input.symbol}), price ${input.price} ${input.currency}, today ${input.changePct.toFixed(2)}%.`,
    `Quant model: direction ${p.direction}, confidence ${Math.round(p.confidence * 100)}%, ${p.horizonDays}-day expected move ${p.expectedMovePct}%.`,
    `Signals: SMA20 ${p.signals.sma20.toFixed(4)}, SMA50 ${p.signals.sma50.toFixed(4)}, 20d momentum ${p.signals.momentum20Pct.toFixed(1)}%, annual vol ${p.signals.annualVolPct.toFixed(0)}%, RSI14 ${p.signals.rsi14.toFixed(0)}.`,
    input.headlines.length
      ? `Recent headlines:\n- ${input.headlines.join("\n- ")}`
      : "No recent headlines were available.",
    'Reply with JSON only: {"summary": string (max 60 words, plain English, no hype), "sentiment": "bullish"|"bearish"|"neutral", "risks": string[] (2 to 3 short items)}. Do not give personal financial advice.',
  ].join("\n");

  const r = await llmJson<{ summary?: unknown; sentiment?: unknown; risks?: unknown }>(
    "You are a careful market analyst writing educational commentary for a trading simulator.",
    prompt,
    { maxTokens: 700, timeoutMs: 8000 },
  );
  if (!r || typeof r.data.summary !== "string") return null;
  const sentiment = r.data.sentiment === "bullish" || r.data.sentiment === "bearish" ? r.data.sentiment : "neutral";
  const risks = Array.isArray(r.data.risks) ? r.data.risks.filter((x): x is string => typeof x === "string").slice(0, 3) : [];
  return { summary: r.data.summary.slice(0, 600), sentiment, risks, model: r.model, generatedByAi: true };
}

function ruleBasedAnalysis(input: AnalysisInput): Analysis {
  const { prediction: p } = input;
  const sentiment = p.direction === "up" ? "bullish" : p.direction === "down" ? "bearish" : "neutral";
  const trend = p.signals.sma20 > p.signals.sma50 ? "an uptrend" : "a downtrend";
  const summary = `${input.name} is in ${trend} with ${p.signals.momentum20Pct.toFixed(1)}% momentum over 20 days. The quant model leans ${p.direction} over ${p.horizonDays} days at ${Math.round(p.confidence * 100)}% confidence. ${DISCLAIMER}`;
  const risks = [
    `Annualised volatility is ${p.signals.annualVolPct.toFixed(0)}%, so prices can move sharply in either direction.`,
    p.signals.rsi14 >= 70 ? "The stock looks overbought, which raises pullback risk." : p.signals.rsi14 <= 30 ? "The stock looks oversold, which can keep falling before a rebound." : "Signals can reverse quickly if the broader market turns.",
  ];
  return { summary, sentiment, risks, model: "rules-engine", generatedByAi: false };
}

/** Plain-English summary of rule-based coaching findings. Falls back to the top findings. */
export async function coachSummary(cards: { tone: string; title: string; detail: string }[], context: string): Promise<{ text: string; model: string }> {
  const fallback = { text: cards.slice(0, 3).map((c) => `${c.title}. ${c.detail}`).join(" "), model: "rules-engine" };
  const r = await llmJson<{ summary?: unknown }>(
    "You are a supportive trading coach for an educational paper-trading simulator. Never give personal financial advice or recommend specific securities.",
    `${context}\nFindings:\n${cards.map((c) => `- [${c.tone}] ${c.title}: ${c.detail}`).join("\n")}\nReply with JSON {"summary": string}: at most 90 words, second person, prioritise the most important risk, end with one concrete habit to practise.`,
    { maxTokens: 600, temperature: 0.3, timeoutMs: 9000 },
  );
  return r && typeof r.data.summary === "string" ? { text: r.data.summary.slice(0, 800), model: r.model } : fallback;
}

export type HorizonNarrative = {
  verdict: "bullish" | "bearish" | "neutral";
  summary: string;
  drivers: string[];
  risks: string[];
  plan: string;
  model: string;
  generatedByAi: boolean;
};

/** Narrative over the quant horizon analysis, news and fundamentals. Falls back to the model's own reasons. */
export async function horizonNarrative(context: string, fallback: Omit<HorizonNarrative, "model" | "generatedByAi">): Promise<HorizonNarrative> {
  const r = await llmJson<{ verdict?: unknown; summary?: unknown; drivers?: unknown; risks?: unknown; plan?: unknown }>(
    "You are a careful equity and derivatives analyst writing educational commentary for a paper-trading simulator. Base every claim on the data given. Never promise returns or give personal financial advice.",
    `${context}\n\nReply with JSON only: {"verdict": "bullish"|"bearish"|"neutral", "summary": string (max 80 words), "drivers": string[] (3 to 4 items: what supports the view, citing numbers), "risks": string[] (2 to 3 items), "plan": string (max 45 words: an example risk-managed approach for this horizon, e.g. entry zone, stop below support, target near resistance, position sizing)}`,
    { maxTokens: 1600, temperature: 0.25 },
  );
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 220)).slice(0, 4) : []);
  if (r && typeof r.data.summary === "string") {
    const v = r.data.verdict;
    return {
      verdict: v === "bullish" || v === "bearish" ? v : "neutral",
      summary: r.data.summary.slice(0, 700),
      drivers: strs(r.data.drivers),
      risks: strs(r.data.risks),
      plan: typeof r.data.plan === "string" ? r.data.plan.slice(0, 400) : fallback.plan,
      model: r.model,
      generatedByAi: true,
    };
  }
  return { ...fallback, model: "rules-engine", generatedByAi: false };
}

export type { ChatTurn };

/** Plain-text chat completion. Returns null when no model is available so the caller can fall back. */
export const llmChat = (system: string, turns: ChatTurn[]): Promise<string | null> => chat(system, turns);
