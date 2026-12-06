/**
 * Technical indicators. Pure functions over number arrays; NaN marks "no value yet".
 * Formulas follow the common TradingView/Pine definitions (Wilder smoothing for RSI, ATR, ADX).
 */
export type Series = number[];
const nan = (n: number): Series => new Array(n).fill(NaN);
const ok = (v: number) => Number.isFinite(v);

export function sma(src: Series, n: number): Series {
  const out = nan(src.length);
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < src.length; i++) {
    if (ok(src[i])) { sum += src[i]; valid++; }
    if (i >= n && ok(src[i - n])) { sum -= src[i - n]; valid--; }
    if (i >= n - 1 && valid === n) out[i] = sum / n;
  }
  return out;
}

function smoothed(src: Series, n: number, alpha: number): Series {
  const out = nan(src.length);
  let prev = NaN;
  let seed = 0;
  let count = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (!ok(v)) continue;
    if (!ok(prev)) {
      seed += v;
      count++;
      if (count === n) { prev = seed / n; out[i] = prev; }
      continue;
    }
    prev = alpha * v + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

export const ema = (src: Series, n: number) => smoothed(src, n, 2 / (n + 1));
/** Wilder's moving average (RMA). */
export const rma = (src: Series, n: number) => smoothed(src, n, 1 / n);

export function wma(src: Series, n: number): Series {
  const out = nan(src.length);
  const denom = (n * (n + 1)) / 2;
  for (let i = n - 1; i < src.length; i++) {
    let s = 0;
    let good = true;
    for (let j = 0; j < n; j++) {
      const v = src[i - j];
      if (!ok(v)) { good = false; break; }
      s += v * (n - j);
    }
    if (good) out[i] = s / denom;
  }
  return out;
}

export function hma(src: Series, n: number): Series {
  const half = wma(src, Math.max(1, Math.floor(n / 2)));
  const full = wma(src, n);
  return wma(half.map((h, i) => 2 * h - full[i]), Math.max(1, Math.round(Math.sqrt(n))));
}

function windowed(src: Series, n: number, fn: (w: number[]) => number): Series {
  const out = nan(src.length);
  for (let i = n - 1; i < src.length; i++) {
    const w = src.slice(i - n + 1, i + 1);
    if (w.every(ok)) out[i] = fn(w);
  }
  return out;
}

export const stdev = (src: Series, n: number) =>
  windowed(src, n, (w) => {
    const m = w.reduce((a, b) => a + b, 0) / w.length;
    return Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / w.length);
  });
export const highest = (src: Series, n: number) => windowed(src, n, (w) => Math.max(...w));
export const lowest = (src: Series, n: number) => windowed(src, n, (w) => Math.min(...w));
export const sum = (src: Series, n: number) => windowed(src, n, (w) => w.reduce((a, b) => a + b, 0));
export const shift = (src: Series, n: number): Series => src.map((_, i) => (i - n >= 0 && i - n < src.length ? src[i - n] : NaN));
export const change = (src: Series, n = 1): Series => src.map((v, i) => (i >= n ? v - src[i - n] : NaN));
export const roc = (src: Series, n: number): Series => src.map((v, i) => (i >= n && src[i - n] ? ((v - src[i - n]) / src[i - n]) * 100 : NaN));

export function rsi(src: Series, n = 14): Series {
  const up = change(src).map((d) => (ok(d) ? Math.max(d, 0) : NaN));
  const down = change(src).map((d) => (ok(d) ? Math.max(-d, 0) : NaN));
  const au = rma(up, n);
  const ad = rma(down, n);
  return au.map((u, i) => (!ok(u) || !ok(ad[i]) ? NaN : ad[i] === 0 ? 100 : 100 - 100 / (1 + u / ad[i])));
}

export function macd(src: Series, fast = 12, slow = 26, signal = 9) {
  const f = ema(src, fast);
  const s = ema(src, slow);
  const line = f.map((v, i) => v - s[i]);
  const sig = ema(line, signal);
  return { macd: line, signal: sig, hist: line.map((v, i) => v - sig[i]) };
}

export function bollinger(src: Series, n = 20, k = 2) {
  const mid = sma(src, n);
  const sd = stdev(src, n);
  return { mid, upper: mid.map((m, i) => m + k * sd[i]), lower: mid.map((m, i) => m - k * sd[i]) };
}

export function trueRange(h: Series, l: Series, c: Series): Series {
  return h.map((hi, i) => (i === 0 ? hi - l[i] : Math.max(hi - l[i], Math.abs(hi - c[i - 1]), Math.abs(l[i] - c[i - 1]))));
}

export const atr = (h: Series, l: Series, c: Series, n = 14) => rma(trueRange(h, l, c), n);

export function stoch(h: Series, l: Series, c: Series, kLen = 14, dLen = 3, smooth = 3) {
  const hh = highest(h, kLen);
  const ll = lowest(l, kLen);
  const raw = c.map((v, i) => (hh[i] - ll[i] ? ((v - ll[i]) / (hh[i] - ll[i])) * 100 : NaN));
  const k = sma(raw, smooth);
  return { k, d: sma(k, dLen) };
}

export function cci(h: Series, l: Series, c: Series, n = 20): Series {
  const tp = h.map((v, i) => (v + l[i] + c[i]) / 3);
  const m = sma(tp, n);
  const md = windowed(tp, n, (w) => {
    const mean = w.reduce((a, b) => a + b, 0) / w.length;
    return w.reduce((a, b) => a + Math.abs(b - mean), 0) / w.length;
  });
  return tp.map((v, i) => (md[i] ? (v - m[i]) / (0.015 * md[i]) : NaN));
}

export function williamsR(h: Series, l: Series, c: Series, n = 14): Series {
  const hh = highest(h, n);
  const ll = lowest(l, n);
  return c.map((v, i) => (hh[i] - ll[i] ? ((hh[i] - v) / (hh[i] - ll[i])) * -100 : NaN));
}

export function mfi(h: Series, l: Series, c: Series, v: Series, n = 14): Series {
  const tp = h.map((x, i) => (x + l[i] + c[i]) / 3);
  const pos = tp.map((t, i) => (i > 0 && t > tp[i - 1] ? t * v[i] : 0));
  const neg = tp.map((t, i) => (i > 0 && t < tp[i - 1] ? t * v[i] : 0));
  const ps = sum(pos, n);
  const ns = sum(neg, n);
  return ps.map((p, i) => (!ok(p) ? NaN : ns[i] === 0 ? 100 : 100 - 100 / (1 + p / ns[i])));
}

export function obv(c: Series, v: Series): Series {
  let acc = 0;
  return c.map((x, i) => {
    if (i > 0) acc += x > c[i - 1] ? v[i] : x < c[i - 1] ? -v[i] : 0;
    return acc;
  });
}

/** Session VWAP, reset at each UTC day. */
export function vwap(time: number[], h: Series, l: Series, c: Series, v: Series): Series {
  let pv = 0;
  let vol = 0;
  let day = -1;
  return c.map((x, i) => {
    const d = Math.floor(time[i] / 86_400);
    if (d !== day) { day = d; pv = 0; vol = 0; }
    const tp = (h[i] + l[i] + x) / 3;
    pv += tp * v[i];
    vol += v[i];
    return vol ? pv / vol : tp;
  });
}

export function adx(h: Series, l: Series, c: Series, n = 14) {
  const plusDM = h.map((x, i) => (i === 0 ? NaN : x - h[i - 1] > l[i - 1] - l[i] && x - h[i - 1] > 0 ? x - h[i - 1] : 0));
  const minusDM = l.map((x, i) => (i === 0 ? NaN : l[i - 1] - x > h[i] - h[i - 1] && l[i - 1] - x > 0 ? l[i - 1] - x : 0));
  const tr = rma(trueRange(h, l, c).map((t, i) => (i === 0 ? NaN : t)), n);
  const plusDI = rma(plusDM, n).map((x, i) => (100 * x) / tr[i]);
  const minusDI = rma(minusDM, n).map((x, i) => (100 * x) / tr[i]);
  const dx = plusDI.map((p, i) => (p + minusDI[i] ? (100 * Math.abs(p - minusDI[i])) / (p + minusDI[i]) : NaN));
  return { adx: rma(dx, n), plusDI, minusDI };
}

export function supertrend(h: Series, l: Series, c: Series, n = 10, mult = 3) {
  const a = atr(h, l, c, n);
  const line = nan(c.length);
  const dir = nan(c.length);
  let upper = NaN;
  let lower = NaN;
  let trend = 1;
  for (let i = 0; i < c.length; i++) {
    if (!ok(a[i])) continue;
    const mid = (h[i] + l[i]) / 2;
    const bu = mid + mult * a[i];
    const bl = mid - mult * a[i];
    upper = ok(upper) && (bu < upper || c[i - 1] > upper) ? Math.min(bu, upper) : bu;
    lower = ok(lower) && (bl > lower || c[i - 1] < lower) ? Math.max(bl, lower) : bl;
    if (ok(upper) && c[i] > upper) trend = 1;
    else if (ok(lower) && c[i] < lower) trend = -1;
    line[i] = trend === 1 ? lower : upper;
    dir[i] = trend;
  }
  return { line, dir };
}

export function donchian(h: Series, l: Series, n = 20) {
  const upper = highest(h, n);
  const lower = lowest(l, n);
  return { upper, lower, mid: upper.map((u, i) => (u + lower[i]) / 2) };
}

export function keltner(h: Series, l: Series, c: Series, n = 20, mult = 2) {
  const mid = ema(c, n);
  const a = atr(h, l, c, n);
  return { mid, upper: mid.map((m, i) => m + mult * a[i]), lower: mid.map((m, i) => m - mult * a[i]) };
}

export function psar(h: Series, l: Series, step = 0.02, maxStep = 0.2): Series {
  const out = nan(h.length);
  if (h.length < 2) return out;
  let up = h[1] >= h[0];
  let sar = up ? l[0] : h[0];
  let ep = up ? h[1] : l[1];
  let af = step;
  for (let i = 1; i < h.length; i++) {
    sar = sar + af * (ep - sar);
    if (up) {
      sar = Math.min(sar, l[i - 1], i > 1 ? l[i - 2] : l[i - 1]);
      if (l[i] < sar) { up = false; sar = ep; ep = l[i]; af = step; }
      else if (h[i] > ep) { ep = h[i]; af = Math.min(af + step, maxStep); }
    } else {
      sar = Math.max(sar, h[i - 1], i > 1 ? h[i - 2] : h[i - 1]);
      if (h[i] > sar) { up = true; sar = ep; ep = h[i]; af = step; }
      else if (l[i] < ep) { ep = l[i]; af = Math.min(af + step, maxStep); }
    }
    out[i] = sar;
  }
  return out;
}

export function ichimoku(h: Series, l: Series, c: Series, conv = 9, base = 26, spanB = 52) {
  const mid = (n: number) => {
    const lo = lowest(l, n);
    return highest(h, n).map((x, i) => (x + lo[i]) / 2);
  };
  const tenkan = mid(conv);
  const kijun = mid(base);
  // Leading spans are plotted `base` bars ahead; within the visible data we shift them forward.
  const spanA = shift(tenkan.map((t, i) => (t + kijun[i]) / 2), base);
  const spanBLine = shift(mid(spanB), base);
  return { tenkan, kijun, spanA, spanB: spanBLine, chikou: shift(c, -base) };
}

/** Heikin Ashi transform of OHLC bars. */
export function heikinAshi<T extends { open: number; high: number; low: number; close: number }>(bars: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const close = (b.open + b.high + b.low + b.close) / 4;
    const open = i === 0 ? (b.open + b.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    out.push({ ...b, open, close, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close) });
  }
  return out;
}
