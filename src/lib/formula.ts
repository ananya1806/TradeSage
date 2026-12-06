/**
 * TradeSage Script: a tiny, safe formula language for custom indicators.
 *
 *   fast = ema(close, 9)
 *   slow = ema(close, 21)
 *   plot(fast - slow, "Spread")
 *
 * Statements are separated by new lines or ";". `name = expr` assigns, `plot(expr, "label")`
 * or a bare expression draws a line. Operators: + - * / % ^, comparisons, and/or/not, a ? b : c.
 * It is parsed into an AST and interpreted. Nothing is ever passed to eval or Function, there is
 * no property access, and only the whitelisted identifiers and functions below exist.
 */
import * as ta from "./indicators";
import type { Bars } from "./indicatorRegistry";

type Value = number | number[];
type Node =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "id"; name: string; pos: number }
  | { t: "un"; op: string; a: Node }
  | { t: "bin"; op: string; a: Node; b: Node }
  | { t: "tern"; c: Node; a: Node; b: Node }
  | { t: "call"; name: string; args: Node[]; pos: number }
  | { t: "idx"; a: Node; n: Node };
type Stmt = { kind: "assign"; name: string; expr: Node } | { kind: "plot"; expr: Node; label?: string };

export class FormulaError extends Error {
  constructor(message: string, readonly line?: number) {
    super(line ? `Line ${line}: ${message}` : message);
    this.name = "FormulaError";
  }
}

const MAX_SOURCE = 2000;
const MAX_STATEMENTS = 30;
const MAX_PLOTS = 8;
const MAX_DEPTH = 64;
const MAX_LEN_ARG = 1000;

type Tok = { k: "num" | "id" | "str" | "op" | "end"; v: string; pos: number };

function tokenize(src: string, line: number): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(src.slice(i));
      if (!m) throw new FormulaError(`Invalid number at column ${i + 1}`, line);
      out.push({ k: "num", v: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ k: "id", v: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = src.indexOf(ch, i + 1);
      if (end < 0) throw new FormulaError("Unterminated string", line);
      out.push({ k: "str", v: src.slice(i + 1, end).slice(0, 40), pos: i });
      i = end + 1;
      continue;
    }
    const two = src.slice(i, i + 2);
    if ([">=", "<=", "==", "!=", "&&", "||"].includes(two)) {
      out.push({ k: "op", v: two, pos: i });
      i += 2;
      continue;
    }
    if ("+-*/%^()<>,?:![]=".includes(ch)) {
      out.push({ k: "op", v: ch, pos: i });
      i++;
      continue;
    }
    throw new FormulaError(`Unexpected character "${ch}" at column ${i + 1}`, line);
  }
  out.push({ k: "end", v: "", pos: src.length });
  return out;
}

function parseExpr(toks: Tok[], line: number): Node {
  let p = 0;
  let depth = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek().k === "op" && peek().v === v;
  const isWord = (v: string) => peek().k === "id" && peek().v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new FormulaError(`Expected "${v}" at column ${peek().pos + 1}`, line);
    p++;
  };
  const guard = () => {
    if (++depth > MAX_DEPTH) throw new FormulaError("Expression is nested too deeply", line);
  };

  function ternary(): Node {
    guard();
    const c = or();
    if (isOp("?")) {
      p++;
      const a = ternary();
      expect(":");
      const b = ternary();
      depth--;
      return { t: "tern", c, a, b };
    }
    depth--;
    return c;
  }
  function or(): Node {
    let a = and();
    while (isOp("||") || isWord("or")) { p++; a = { t: "bin", op: "or", a, b: and() }; }
    return a;
  }
  function and(): Node {
    let a = cmp();
    while (isOp("&&") || isWord("and")) { p++; a = { t: "bin", op: "and", a, b: cmp() }; }
    return a;
  }
  function cmp(): Node {
    let a = add();
    while (peek().k === "op" && [">", "<", ">=", "<=", "==", "!="].includes(peek().v)) {
      const op = toks[p++].v;
      a = { t: "bin", op, a, b: add() };
    }
    return a;
  }
  function add(): Node {
    let a = mul();
    while (isOp("+") || isOp("-")) { const op = toks[p++].v; a = { t: "bin", op, a, b: mul() }; }
    return a;
  }
  function mul(): Node {
    let a = unary();
    while (isOp("*") || isOp("/") || isOp("%")) { const op = toks[p++].v; a = { t: "bin", op, a, b: unary() }; }
    return a;
  }
  function unary(): Node {
    if (isOp("-") || isOp("!") || isWord("not")) {
      guard();
      const op = toks[p++].v === "-" ? "neg" : "not";
      const a = unary();
      depth--;
      return { t: "un", op, a };
    }
    return power();
  }
  function power(): Node {
    const a = postfix();
    if (isOp("^")) { p++; return { t: "bin", op: "^", a, b: unary() }; }
    return a;
  }
  function postfix(): Node {
    let a = primary();
    while (isOp("[")) {
      p++;
      const n = ternary();
      expect("]");
      a = { t: "idx", a, n };
    }
    return a;
  }
  function primary(): Node {
    const tok = peek();
    if (tok.k === "num") { p++; return { t: "num", v: Number(tok.v) }; }
    if (tok.k === "str") { p++; return { t: "str", v: tok.v }; }
    if (tok.k === "id") {
      p++;
      if (isOp("(")) {
        p++;
        const args: Node[] = [];
        if (!isOp(")")) {
          args.push(ternary());
          while (isOp(",")) { p++; args.push(ternary()); }
        }
        expect(")");
        return { t: "call", name: tok.v.toLowerCase(), args, pos: tok.pos };
      }
      return { t: "id", name: tok.v, pos: tok.pos };
    }
    if (isOp("(")) {
      p++;
      guard();
      const e = ternary();
      depth--;
      expect(")");
      return e;
    }
    throw new FormulaError(tok.k === "end" ? "Unexpected end of formula" : `Unexpected "${tok.v}" at column ${tok.pos + 1}`, line);
  }

  const e = ternary();
  if (peek().k !== "end") throw new FormulaError(`Unexpected "${peek().v}" at column ${peek().pos + 1}`, line);
  return e;
}

const RESERVED = new Set(["open", "high", "low", "close", "volume", "hl2", "hlc3", "ohlc4", "bar_index", "na", "true", "false", "and", "or", "not"]);

export function parseFormula(source: string): Stmt[] {
  if (source.length > MAX_SOURCE) throw new FormulaError(`Formula is longer than ${MAX_SOURCE} characters`);
  // Browsers send textarea line breaks as CRLF; a stray \r would stop `//` comments being stripped.
  const lines = source.replace(/\r\n?/g, "\n").split(/\n|;/).map((s) => s.replace(/\/\/.*$/, "").trim());
  const stmts: Stmt[] = [];
  lines.forEach((text, i) => {
    if (!text) return;
    const line = i + 1;
    const assign = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*(.+)$/.exec(text);
    if (assign) {
      if (RESERVED.has(assign[1]) || FUNCTIONS[assign[1].toLowerCase()]) throw new FormulaError(`"${assign[1]}" is a built-in name`, line);
      stmts.push({ kind: "assign", name: assign[1], expr: parseExpr(tokenize(assign[2], line), line) });
      return;
    }
    const node = parseExpr(tokenize(text, line), line);
    if (node.t === "call" && node.name === "plot") {
      if (!node.args.length) throw new FormulaError("plot() needs a value", line);
      const label = node.args[1]?.t === "str" ? node.args[1].v : undefined;
      stmts.push({ kind: "plot", expr: node.args[0], label });
    } else {
      stmts.push({ kind: "plot", expr: node });
    }
  });
  if (!stmts.length) throw new FormulaError("Formula is empty");
  if (stmts.length > MAX_STATEMENTS) throw new FormulaError(`Use at most ${MAX_STATEMENTS} statements`);
  if (stmts.filter((s) => s.kind === "plot").length > MAX_PLOTS) throw new FormulaError(`Plot at most ${MAX_PLOTS} lines`);
  if (!stmts.some((s) => s.kind === "plot")) throw new FormulaError("Nothing to plot. Add plot(...) or end with an expression.");
  checkNames(stmts);
  return stmts;
}

/** Static checks so mistakes surface while typing and before saving, not only when drawing. */
function checkNames(stmts: Stmt[]) {
  const known = new Set(RESERVED);
  stmts.forEach((s, i) => {
    const visit = (n: Node): void => {
      switch (n.t) {
        case "id":
          if (!known.has(n.name)) throw new FormulaError(`Unknown name "${n.name}"`, i + 1);
          return;
        case "call": {
          const fn = FUNCTIONS[n.name];
          if (!fn) throw new FormulaError(`Unknown function "${n.name}()"`, i + 1);
          if (n.args.length < fn.min || n.args.length > fn.max) {
            throw new FormulaError(`${n.name}() takes ${fn.min === fn.max ? fn.min : `${fn.min} to ${fn.max}`} argument(s)`, i + 1);
          }
          n.args.forEach(visit);
          return;
        }
        case "un": return visit(n.a);
        case "bin": visit(n.a); return visit(n.b);
        case "tern": visit(n.c); visit(n.a); return visit(n.b);
        case "idx": visit(n.a); return visit(n.n);
        case "str": throw new FormulaError("Text is only allowed as a plot label", i + 1);
        default: return;
      }
    };
    visit(s.expr);
    if (s.kind === "assign") known.add(s.name);
  });
}

// ---------- evaluation ----------

type Ctx = { n: number; bars: Bars; vars: Map<string, Value> };

const asSeries = (v: Value, n: number): number[] => (typeof v === "number" ? new Array(n).fill(v) : v);
const lenArg = (v: Value, name: string): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new FormulaError(`${name}: length must be a number`);
  return Math.min(MAX_LEN_ARG, Math.max(1, Math.round(v)));
};
const num = (v: Value | undefined, d: number) => (typeof v === "number" ? v : d);

function map2(a: Value, b: Value, f: (x: number, y: number) => number, n: number): Value {
  if (typeof a === "number" && typeof b === "number") return f(a, b);
  const A = asSeries(a, n);
  const B = asSeries(b, n);
  return A.map((x, i) => f(x, B[i]));
}

type Fn = { min: number; max: number; run: (args: Value[], ctx: Ctx) => Value };
const S = (v: Value, ctx: Ctx) => asSeries(v, ctx.n);

const FUNCTIONS: Record<string, Fn> = {
  sma: { min: 2, max: 2, run: ([s, l], c) => ta.sma(S(s, c), lenArg(l, "sma")) },
  ema: { min: 2, max: 2, run: ([s, l], c) => ta.ema(S(s, c), lenArg(l, "ema")) },
  wma: { min: 2, max: 2, run: ([s, l], c) => ta.wma(S(s, c), lenArg(l, "wma")) },
  rma: { min: 2, max: 2, run: ([s, l], c) => ta.rma(S(s, c), lenArg(l, "rma")) },
  hma: { min: 2, max: 2, run: ([s, l], c) => ta.hma(S(s, c), lenArg(l, "hma")) },
  rsi: { min: 2, max: 2, run: ([s, l], c) => ta.rsi(S(s, c), lenArg(l, "rsi")) },
  stdev: { min: 2, max: 2, run: ([s, l], c) => ta.stdev(S(s, c), lenArg(l, "stdev")) },
  highest: { min: 2, max: 2, run: ([s, l], c) => ta.highest(S(s, c), lenArg(l, "highest")) },
  lowest: { min: 2, max: 2, run: ([s, l], c) => ta.lowest(S(s, c), lenArg(l, "lowest")) },
  sum: { min: 2, max: 2, run: ([s, l], c) => ta.sum(S(s, c), lenArg(l, "sum")) },
  change: { min: 1, max: 2, run: ([s, l], c) => ta.change(S(s, c), l == null ? 1 : lenArg(l, "change")) },
  roc: { min: 2, max: 2, run: ([s, l], c) => ta.roc(S(s, c), lenArg(l, "roc")) },
  ref: { min: 2, max: 2, run: ([s, l], c) => ta.shift(S(s, c), lenArg(l, "ref")) },
  cum: { min: 1, max: 1, run: ([s], c) => { let a = 0; return S(s, c).map((v) => (Number.isFinite(v) ? (a += v) : a)); } },
  atr: { min: 1, max: 1, run: ([l], c) => ta.atr(c.bars.high, c.bars.low, c.bars.close, lenArg(l, "atr")) },
  vwap: { min: 0, max: 0, run: (_, c) => ta.vwap(c.bars.time, c.bars.high, c.bars.low, c.bars.close, c.bars.volume) },
  obv: { min: 0, max: 0, run: (_, c) => ta.obv(c.bars.close, c.bars.volume) },
  macd: { min: 1, max: 3, run: ([s, f, sl], c) => ta.macd(S(s, c), lenArg(f ?? 12, "macd"), lenArg(sl ?? 26, "macd")).macd },
  macd_signal: { min: 1, max: 4, run: ([s, f, sl, sg], c) => ta.macd(S(s, c), lenArg(f ?? 12, "macd"), lenArg(sl ?? 26, "macd"), lenArg(sg ?? 9, "macd")).signal },
  bb_upper: { min: 2, max: 3, run: ([s, l, k], c) => ta.bollinger(S(s, c), lenArg(l, "bb_upper"), num(k, 2)).upper },
  bb_lower: { min: 2, max: 3, run: ([s, l, k], c) => ta.bollinger(S(s, c), lenArg(l, "bb_lower"), num(k, 2)).lower },
  crossover: { min: 2, max: 2, run: ([a, b], c) => { const A = S(a, c); const B = S(b, c); return A.map((v, i) => (i > 0 && v > B[i] && A[i - 1] <= B[i - 1] ? 1 : 0)); } },
  crossunder: { min: 2, max: 2, run: ([a, b], c) => { const A = S(a, c); const B = S(b, c); return A.map((v, i) => (i > 0 && v < B[i] && A[i - 1] >= B[i - 1] ? 1 : 0)); } },
  nz: { min: 1, max: 2, run: ([x, d], c) => map2(x, d ?? 0, (v, dv) => (Number.isFinite(v) ? v : dv), c.n) },
  iff: { min: 3, max: 3, run: ([cond, a, b], c) => { const C = S(cond, c); const A = S(a, c); const B = S(b, c); return C.map((v, i) => (v ? A[i] : B[i])); } },
  abs: { min: 1, max: 1, run: ([x], c) => map2(x, 0, (v) => Math.abs(v), c.n) },
  sqrt: { min: 1, max: 1, run: ([x], c) => map2(x, 0, (v) => Math.sqrt(v), c.n) },
  log: { min: 1, max: 1, run: ([x], c) => map2(x, 0, (v) => Math.log(v), c.n) },
  exp: { min: 1, max: 1, run: ([x], c) => map2(x, 0, (v) => Math.exp(v), c.n) },
  round: { min: 1, max: 1, run: ([x], c) => map2(x, 0, (v) => Math.round(v), c.n) },
  floor: { min: 1, max: 1, run: ([x], c) => map2(x, 0, (v) => Math.floor(v), c.n) },
  ceil: { min: 1, max: 1, run: ([x], c) => map2(x, 0, (v) => Math.ceil(v), c.n) },
  pow: { min: 2, max: 2, run: ([x, y], c) => map2(x, y, Math.pow, c.n) },
  max: { min: 2, max: 2, run: ([x, y], c) => map2(x, y, Math.max, c.n) },
  min: { min: 2, max: 2, run: ([x, y], c) => map2(x, y, Math.min, c.n) },
  avg: { min: 2, max: 2, run: ([x, y], c) => map2(x, y, (a, b) => (a + b) / 2, c.n) },
};

export const FORMULA_FUNCTIONS = Object.keys(FUNCTIONS).sort();
export const FORMULA_VARIABLES = ["open", "high", "low", "close", "volume", "hl2", "hlc3", "ohlc4", "bar_index", "na"];

function evaluate(node: Node, ctx: Ctx): Value {
  switch (node.t) {
    case "num":
      return node.v;
    case "str":
      throw new FormulaError("Text is only allowed as a plot label");
    case "id": {
      const b = ctx.bars;
      switch (node.name) {
        case "open": return b.open;
        case "high": return b.high;
        case "low": return b.low;
        case "close": return b.close;
        case "volume": return b.volume;
        case "hl2": return b.high.map((h, i) => (h + b.low[i]) / 2);
        case "hlc3": return b.high.map((h, i) => (h + b.low[i] + b.close[i]) / 3);
        case "ohlc4": return b.open.map((o, i) => (o + b.high[i] + b.low[i] + b.close[i]) / 4);
        case "bar_index": return b.close.map((_, i) => i);
        case "na": return NaN;
        case "true": return 1;
        case "false": return 0;
      }
      const v = ctx.vars.get(node.name);
      if (v === undefined) throw new FormulaError(`Unknown name "${node.name}"`);
      return v;
    }
    case "un": {
      const a = evaluate(node.a, ctx);
      return map2(a, 0, node.op === "neg" ? (x) => -x : (x) => (x ? 0 : 1), ctx.n);
    }
    case "bin": {
      const a = evaluate(node.a, ctx);
      const b = evaluate(node.b, ctx);
      const ops: Record<string, (x: number, y: number) => number> = {
        "+": (x, y) => x + y, "-": (x, y) => x - y, "*": (x, y) => x * y, "/": (x, y) => (y === 0 ? NaN : x / y), "%": (x, y) => x % y, "^": Math.pow,
        ">": (x, y) => +(x > y), "<": (x, y) => +(x < y), ">=": (x, y) => +(x >= y), "<=": (x, y) => +(x <= y), "==": (x, y) => +(x === y), "!=": (x, y) => +(x !== y),
        and: (x, y) => +(!!x && !!y), or: (x, y) => +(!!x || !!y),
      };
      return map2(a, b, ops[node.op], ctx.n);
    }
    case "tern": {
      const c = asSeries(evaluate(node.c, ctx), ctx.n);
      const a = asSeries(evaluate(node.a, ctx), ctx.n);
      const b = asSeries(evaluate(node.b, ctx), ctx.n);
      return c.map((v, i) => (v ? a[i] : b[i]));
    }
    case "idx": {
      const n = evaluate(node.n, ctx);
      return ta.shift(asSeries(evaluate(node.a, ctx), ctx.n), lenArg(n, "[]"));
    }
    case "call": {
      const fn = FUNCTIONS[node.name];
      if (!fn) throw new FormulaError(`Unknown function "${node.name}()"`);
      if (node.args.length < fn.min || node.args.length > fn.max) {
        throw new FormulaError(`${node.name}() takes ${fn.min === fn.max ? fn.min : `${fn.min} to ${fn.max}`} argument(s)`);
      }
      return fn.run(node.args.map((a) => evaluate(a, ctx)), ctx);
    }
  }
}

export type FormulaPlot = { label: string; values: number[] };

export function runFormula(source: string, bars: Bars): FormulaPlot[] {
  const stmts = parseFormula(source);
  const ctx: Ctx = { n: bars.close.length, bars, vars: new Map() };
  const plots: FormulaPlot[] = [];
  stmts.forEach((s, i) => {
    try {
      const v = evaluate(s.expr, ctx);
      if (s.kind === "assign") ctx.vars.set(s.name, v);
      else plots.push({ label: s.label ?? `Plot ${plots.length + 1}`, values: asSeries(v, ctx.n) });
    } catch (e) {
      if (e instanceof FormulaError && !e.line) throw new FormulaError(e.message, i + 1);
      throw e;
    }
  });
  return plots;
}

/** Parse-only validation, used on the server before saving. */
export function validateFormula(source: string): string | null {
  try {
    parseFormula(source);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "Invalid formula";
  }
}
