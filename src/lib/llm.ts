import { emitMetric } from "./metrics";

/**
 * The one place the app talks to a language model: Amazon Bedrock (Converse API), authorised by the
 * function's IAM role, so there is no API key. Every caller keeps a rule-based fallback; this module
 * returns null on any problem (no model configured, access not enabled, throttled, timeout, bad JSON).
 *
 * BEDROCK_MODEL_ID names the model or inference profile. Empty means "no model": the app runs on
 * its rule-based text, exactly as it does for any failed call.
 */

export type ChatTurn = { role: "user" | "assistant"; content: string };
export type LlmOpts = { maxTokens?: number; temperature?: number; timeoutMs?: number };
export type ConverseRequest = { modelId: string; system: string; turns: ChatTurn[]; maxTokens: number; temperature: number; timeoutMs: number };
export type ConverseFn = (req: ConverseRequest) => Promise<string | null>;

let backend: ConverseFn | null = null;
/** Test hook: replaces the call to Bedrock. */
export function setLlmBackend(fn: ConverseFn | null) {
  backend = fn;
}

export const llmModelId = (): string | null => process.env.BEDROCK_MODEL_ID?.trim() || null;
export const llmConfigured = (): boolean => !!llmModelId();

/** Bedrock wants the first turn from the user and roles that alternate; the chat history may not. */
export function normalizeTurns(turns: ChatTurn[]): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (const t of turns) {
    const content = t.content.trim();
    if (!content) continue;
    const last = out.at(-1);
    if (last && last.role === t.role) last.content += `\n\n${content}`;
    else out.push({ role: t.role, content });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

async function bedrockConverse(req: ConverseRequest): Promise<string | null> {
  const { BedrockRuntimeClient, ConverseCommand } = await import("@aws-sdk/client-bedrock-runtime");
  const g = globalThis as typeof globalThis & { __tradesageBedrock?: InstanceType<typeof BedrockRuntimeClient> };
  g.__tradesageBedrock ??= new BedrockRuntimeClient({ region: process.env.AWS_REGION ?? "us-east-1", maxAttempts: 2 });
  const res = await g.__tradesageBedrock.send(
    new ConverseCommand({
      modelId: req.modelId,
      system: [{ text: req.system }],
      messages: req.turns.map((t) => ({ role: t.role, content: [{ text: t.content }] })),
      inferenceConfig: { maxTokens: req.maxTokens, temperature: req.temperature },
    }),
    { abortSignal: AbortSignal.timeout(req.timeoutMs) },
  );
  const text = (res.output?.message?.content ?? []).map((c) => c.text ?? "").join("").trim();
  return text || null;
}

/** Plain-text completion. Null when no model is configured or the call fails. */
export async function llmText(system: string, turns: ChatTurn[], opts: LlmOpts = {}): Promise<{ text: string; model: string } | null> {
  const modelId = llmModelId();
  if (!modelId) return null;
  const messages = normalizeTurns(turns);
  if (!messages.length) return null;
  try {
    const text = await (backend ?? bedrockConverse)({
      modelId,
      system,
      turns: messages,
      maxTokens: opts.maxTokens ?? 1400,
      temperature: opts.temperature ?? 0.3,
      timeoutMs: opts.timeoutMs ?? 12_000,
    });
    emitMetric(text ? "AiCall" : "AiEmpty");
    return text ? { text, model: modelId } : null;
  } catch (e) {
    emitMetric("AiFailure", 1, { reason: e instanceof Error ? e.name : "unknown" });
    console.error("language model call failed", e instanceof Error ? e.name : e);
    return null;
  }
}

/** Pulls the JSON object out of a reply, tolerating code fences and a sentence before or after it. */
export function parseJsonObject<T>(text: string): T | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const v: unknown = JSON.parse(text.slice(start, end + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? (v as T) : null;
  } catch {
    return null;
  }
}

/** One JSON reply. Null on any failure, including a reply that is not a JSON object. */
export async function llmJson<T>(system: string, user: string, opts: LlmOpts = {}): Promise<{ data: T; model: string } | null> {
  const r = await llmText(`${system}\nReply with a single JSON object and nothing else.`, [{ role: "user", content: user }], { temperature: 0.2, maxTokens: 1500, ...opts });
  if (!r) return null;
  const data = parseJsonObject<T>(r.text);
  if (!data) emitMetric("AiBadJson");
  return data ? { data, model: r.model } : null;
}

/** Plain-text chat. Null when unavailable so the caller can fall back. */
export async function llmChat(system: string, turns: ChatTurn[]): Promise<string | null> {
  return (await llmText(system, turns, { temperature: 0.35, maxTokens: 1400, timeoutMs: 25_000 }))?.text ?? null;
}
