import { FORMULA_FUNCTIONS, FORMULA_VARIABLES, runFormula, validateFormula } from "./formula";
import { llmConfigured, llmJson } from "./llm";
import type { Bars } from "./indicatorRegistry";

export type IndicatorDraft = {
  name: string;
  placement: "overlay" | "pane";
  formula: string;
  understanding: { goal: string; inputs: string[]; calculation: string[]; useCase: string; output: string };
  model: string;
};

const SPEC = `You write indicators in "TradeSage Script", a tiny expression language. Rules:
- One statement per line. Assign with: name = expr. Draw with: plot(expr, "Label"). Comments start with //.
- Data series: ${FORMULA_VARIABLES.join(", ")}. Use close[1] for the previous bar's value.
- Operators: + - * / % > < >= <= == != and or not, and the ternary cond ? a : b.
- Functions (no others exist): ${FORMULA_FUNCTIONS.join(", ")}.
  Lengths are the 2nd argument, e.g. sma(close, 20), ema(close, 9), rsi(close, 14), atr(14), stdev(close, 20),
  highest(high, 20), lowest(low, 20), macd(close, 12, 26), macd_signal(close, 12, 26, 9), bb_upper(close, 20, 2),
  crossover(a, b) and crossunder(a, b) return 1 on the crossing bar else 0, iff(cond, a, b), nz(x, 0), ref(x, n).
- No loops, no if statements, no strategy/order functions, no inputs, no colors, no var keyword.
- Use 1 to 4 plot() calls. Keep it under 15 lines.
- placement is "overlay" when the plot is on the price scale (moving averages, bands, levels), else "pane".`;

const FORMAT = `Reply with JSON only:
{"name": string (max 30 chars),
 "placement": "overlay" | "pane",
 "formula": string (the script, newline separated),
 "understanding": {
   "goal": string (one sentence: what the user wants),
   "inputs": string[] (data and parameters used, e.g. "Close price", "20-bar SMA"),
   "calculation": string[] (2 to 5 short steps),
   "useCase": string (what it helps decide, e.g. trend entries, momentum exhaustion, profit-taking),
   "output": string (what appears on the chart and how to read it)
 }}`;

/** Synthetic bars to make sure a draft actually runs, not just parses. */
function sampleBars(n = 120): Bars {
  const time: number[] = [], open: number[] = [], high: number[] = [], low: number[] = [], close: number[] = [], volume: number[] = [];
  let p = 100;
  for (let i = 0; i < n; i++) {
    const o = p;
    p = p * (1 + Math.sin(i / 7) * 0.01 + (i % 5 === 0 ? -0.006 : 0.004));
    time.push(1_700_000_000 + i * 86_400);
    open.push(o);
    close.push(p);
    high.push(Math.max(o, p) * 1.004);
    low.push(Math.min(o, p) * 0.996);
    volume.push(1_000_000 + (i % 9) * 50_000);
  }
  return { time, open, high, low, close, volume };
}

export function checkDraftFormula(formula: string): string | null {
  const err = validateFormula(formula);
  if (err) return err;
  try {
    const plots = runFormula(formula, sampleBars());
    if (!plots.length) return "The script has no plot() output.";
  } catch (e) {
    return e instanceof Error ? e.message : "The script failed to run.";
  }
  return null;
}

type Raw = { name?: unknown; placement?: unknown; formula?: unknown; understanding?: Record<string, unknown> };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 160)).slice(0, 6) : []);

/** Turns a plain-English description into a validated script. Retries once with the error if the first draft fails. */
export async function draftIndicator(description: string): Promise<IndicatorDraft | { error: string }> {
  let prompt = `User request:\n"""${description.slice(0, 1200)}"""\n\n${FORMAT}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await llmJson<Raw>(`${SPEC}\nYou help traders in an educational simulator. Never promise profits.`, prompt, { maxTokens: 1800, temperature: 0.1 });
    if (!r) return { error: llmConfigured() ? "The AI service is busy. Try again in a moment." : "AI drafting is not switched on for this server yet." };
    const formula = str(r.data.formula, 2000).replace(/\r/g, "");
    const err = formula ? checkDraftFormula(formula) : "Empty formula.";
    if (!err) {
      const u = r.data.understanding ?? {};
      return {
        name: str(r.data.name, 40) || "AI indicator",
        placement: r.data.placement === "overlay" ? "overlay" : "pane",
        formula,
        understanding: { goal: str(u.goal, 300), inputs: list(u.inputs), calculation: list(u.calculation), useCase: str(u.useCase, 300), output: str(u.output, 300) },
        model: r.model,
      };
    }
    prompt += `\n\nYour previous formula was:\n${formula}\nIt failed with: ${err}\nFix it using only the allowed functions and syntax.`;
  }
  return { error: "The AI could not produce a valid script for that. Try describing it more simply." };
}
