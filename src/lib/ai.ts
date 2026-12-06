import type { Prediction } from "./predict";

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

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const DEFAULT_MODEL = "openai/gpt-oss-120b";
const DISCLAIMER = "Educational analysis only, not financial advice.";

/**
 * Calls Groq (OpenAI-compatible API) for a short structured analysis. Without a key,
 * or if Groq is unreachable, a deterministic rules-based summary is returned instead,
 * so the UI never breaks.
 */
export async function analyzeStock(input: AnalysisInput): Promise<Analysis> {
  const apiKey = process.env.GROQ_API_KEY;
  if (apiKey) {
    const ai = await callGroq(apiKey, input);
    if (ai) return ai;
  }
  return ruleBasedAnalysis(input);
}

async function callGroq(apiKey: string, input: AnalysisInput): Promise<Analysis | null> {
  const model = process.env.GROQ_MODEL || DEFAULT_MODEL;
  // gpt-oss models are reasoning models: keep thinking short so the JSON answer is not cut off.
  const reasoning = model.includes("gpt-oss") ? { reasoning_effort: "low", include_reasoning: false } : {};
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

  try {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 1200,
        ...reasoning,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "You are a careful market analyst writing educational commentary for a trading simulator." },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = json.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content) as { summary?: unknown; sentiment?: unknown; risks?: unknown };
    const sentiment = parsed.sentiment === "bullish" || parsed.sentiment === "bearish" ? parsed.sentiment : "neutral";
    const risks = Array.isArray(parsed.risks)
      ? parsed.risks.filter((r): r is string => typeof r === "string").slice(0, 3)
      : [];
    if (typeof parsed.summary !== "string") return null;
    return { summary: parsed.summary.slice(0, 600), sentiment, risks, model, generatedByAi: true };
  } catch {
    return null;
  }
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
  const apiKey = process.env.GROQ_API_KEY;
  const fallback = { text: cards.slice(0, 3).map((c) => `${c.title}. ${c.detail}`).join(" "), model: "rules-engine" };
  if (!apiKey) return fallback;
  const model = process.env.GROQ_MODEL || DEFAULT_MODEL;
  try {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 900,
        ...(model.includes("gpt-oss") ? { reasoning_effort: "low", include_reasoning: false } : {}),
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "You are a supportive trading coach for an educational paper-trading simulator. Never give personal financial advice or recommend specific securities." },
          {
            role: "user",
            content: `${context}\nFindings:\n${cards.map((c) => `- [${c.tone}] ${c.title}: ${c.detail}`).join("\n")}\nReply with JSON {"summary": string}: at most 90 words, second person, prioritise the most important risk, end with one concrete habit to practise.`,
          },
        ],
      }),
      signal: AbortSignal.timeout(9000),
      cache: "no-store",
    });
    if (!res.ok) return fallback;
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const parsed = JSON.parse(json.choices?.[0]?.message?.content ?? "{}") as { summary?: unknown };
    return typeof parsed.summary === "string" ? { text: parsed.summary.slice(0, 800), model } : fallback;
  } catch {
    return fallback;
  }
}

/** One JSON-mode Groq call. Returns null without a key or on any failure, so callers can fall back. */
export async function groqJson<T>(system: string, user: string, opts: { maxTokens?: number; temperature?: number; timeoutMs?: number } = {}): Promise<{ data: T; model: string } | null> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GROQ_MODEL || DEFAULT_MODEL;
  try {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: opts.temperature ?? 0.2,
        max_tokens: opts.maxTokens ?? 1500,
        ...(model.includes("gpt-oss") ? { reasoning_effort: "low", include_reasoning: false } : {}),
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 12_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = json.choices?.[0]?.message?.content;
    return content ? { data: JSON.parse(content) as T, model } : null;
  } catch {
    return null;
  }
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
  const r = await groqJson<{ verdict?: unknown; summary?: unknown; drivers?: unknown; risks?: unknown; plan?: unknown }>(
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

export type ChatTurn = { role: "user" | "assistant"; content: string };

/** Plain-text chat completion. Returns null without a key or on failure so the caller can fall back. */
export async function groqChat(system: string, turns: ChatTurn[]): Promise<string | null> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GROQ_MODEL || DEFAULT_MODEL;
  try {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.35,
        max_tokens: 1400,
        ...(model.includes("gpt-oss") ? { reasoning_effort: "low", include_reasoning: false } : {}),
        messages: [{ role: "system", content: system }, ...turns],
      }),
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = json.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch {
    return null;
  }
}
