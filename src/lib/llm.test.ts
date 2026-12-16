import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeStock, coachSummary } from "./ai";
import { llmChat, llmConfigured, llmJson, normalizeTurns, parseJsonObject, setLlmBackend, type ConverseRequest } from "./llm";
import type { Prediction } from "./predict";

beforeEach(() => vi.stubEnv("BEDROCK_MODEL_ID", "test-model"));
afterEach(() => {
  setLlmBackend(null);
  vi.unstubAllEnvs();
});

describe("normalizeTurns", () => {
  it("starts with the user, alternates roles and drops empty turns", () => {
    expect(
      normalizeTurns([
        { role: "assistant", content: "hello" },
        { role: "user", content: "a" },
        { role: "user", content: "b" },
        { role: "assistant", content: "  " },
        { role: "assistant", content: "c" },
      ]),
    ).toEqual([
      { role: "user", content: "a\n\nb" },
      { role: "assistant", content: "c" },
    ]);
  });
  it("returns nothing when there is no user turn", () => {
    expect(normalizeTurns([{ role: "assistant", content: "x" }])).toEqual([]);
  });
});

describe("parseJsonObject", () => {
  it("reads plain, fenced and wrapped JSON and refuses the rest", () => {
    expect(parseJsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonObject('Here you go:\n```json\n{"a":{"b":2}}\n```')).toEqual({ a: { b: 2 } });
    expect(parseJsonObject("no json")).toBeNull();
    expect(parseJsonObject("{broken")).toBeNull();
    expect(parseJsonObject("[1,2]")).toBeNull();
  });
});

describe("llm calls", () => {
  it("is off without a model id and never calls the backend", async () => {
    vi.stubEnv("BEDROCK_MODEL_ID", "");
    const backend = vi.fn(async () => "{}");
    setLlmBackend(backend);
    expect(llmConfigured()).toBe(false);
    expect(await llmJson("s", "u")).toBeNull();
    expect(await llmChat("s", [{ role: "user", content: "hi" }])).toBeNull();
    expect(backend).not.toHaveBeenCalled();
  });

  it("sends the model id, system prompt and cleaned turns", async () => {
    let seen: ConverseRequest | undefined;
    setLlmBackend(async (r) => ((seen = r), "hello"));
    const out = await llmChat("be brief", [{ role: "assistant", content: "old" }, { role: "user", content: "hi" }]);
    expect(out).toBe("hello");
    expect(seen).toMatchObject({ modelId: "test-model", system: "be brief", turns: [{ role: "user", content: "hi" }] });
  });

  it("returns null when the backend throws, is empty, or answers with bad JSON", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setLlmBackend(async () => { throw new Error("AccessDeniedException"); });
    expect(await llmJson("s", "u")).toBeNull();
    setLlmBackend(async () => null);
    expect(await llmJson("s", "u")).toBeNull();
    setLlmBackend(async () => "sorry, I cannot");
    expect(await llmJson("s", "u")).toBeNull();
  });

  it("parses a JSON reply and reports the model", async () => {
    setLlmBackend(async () => '```json\n{"x": 1}\n```');
    expect(await llmJson<{ x: number }>("s", "u")).toEqual({ data: { x: 1 }, model: "test-model" });
  });
});

const prediction = {
  direction: "up", confidence: 0.6, horizonDays: 5, expectedMovePct: 2,
  signals: { sma20: 10, sma50: 9, momentum20Pct: 3, annualVolPct: 30, rsi14: 55 },
} as unknown as Prediction;
const stock = { symbol: "AAPL", name: "Apple", price: 100, currency: "USD", changePct: 1, prediction, headlines: [] };

describe("features keep their rule-based fallback", () => {
  it("analysis uses the model when it answers properly", async () => {
    setLlmBackend(async () => '{"summary":"Calm trend.","sentiment":"bullish","risks":["Volatility","Rates","x","y"]}');
    const a = await analyzeStock(stock);
    expect(a).toMatchObject({ summary: "Calm trend.", sentiment: "bullish", generatedByAi: true, model: "test-model" });
    expect(a.risks).toHaveLength(3);
  });
  it("analysis falls back to rules when the model is down or answers badly", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const backend of [async () => { throw new Error("ThrottlingException"); }, async () => '{"sentiment":"bullish"}', async () => "not json"]) {
      setLlmBackend(backend);
      expect(await analyzeStock(stock)).toMatchObject({ generatedByAi: false, model: "rules-engine" });
    }
  });
  it("analysis falls back to rules when no model is configured", async () => {
    vi.stubEnv("BEDROCK_MODEL_ID", "");
    expect(await analyzeStock(stock)).toMatchObject({ generatedByAi: false, model: "rules-engine" });
  });
  it("coach summary uses the model, or the top findings on failure", async () => {
    const cards = [{ tone: "warn", title: "Concentrated", detail: "70% in one stock" }];
    setLlmBackend(async () => '{"summary":"Spread your bets."}');
    expect(await coachSummary(cards, "ctx")).toEqual({ text: "Spread your bets.", model: "test-model" });
    setLlmBackend(async () => null);
    expect(await coachSummary(cards, "ctx")).toEqual({ text: "Concentrated. 70% in one stock", model: "rules-engine" });
  });
});
