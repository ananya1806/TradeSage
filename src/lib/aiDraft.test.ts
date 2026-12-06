import { describe, expect, it } from "vitest";
import { checkDraftFormula } from "./aiDraft";

describe("checkDraftFormula", () => {
  it("accepts a runnable script", () => {
    expect(checkDraftFormula('fast = ema(close, 9)\nslow = ema(close, 21)\nplot(crossover(fast, slow), "Cross")')).toBeNull();
  });
  it("rejects unknown functions, bad syntax and scripts without output", () => {
    expect(checkDraftFormula("plot(supertrendz(close, 10))")).toMatch(/supertrendz/i);
    expect(checkDraftFormula("x = (close +")).not.toBeNull();
    expect(checkDraftFormula("x = sma(close, 5)")).toMatch(/plot/i);
  });
});

describe("line endings", () => {
  it("accepts comments in scripts submitted with CRLF line breaks", () => {
    expect(checkDraftFormula('a = ema(close, 9)\r\n// a comment\r\nplot(a, "A")')).toBeNull();
  });
});
