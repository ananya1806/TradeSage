/**
 * Yahoo Finance's public streaming feed (the one yfinance uses): free, keyless, push-based.
 * The browser connects directly, so live ticks cost the app's servers nothing. It is unofficial,
 * so callers must treat it as a best-effort enhancement on top of polling.
 *
 * Messages are base64-encoded protobuf `PricingData`; this file decodes the fields we use.
 */

export type StreamTick = {
  id: string;
  price?: number;
  time?: number;
  changePercent?: number;
  change?: number;
  dayVolume?: number;
  dayHigh?: number;
  dayLow?: number;
  previousClose?: number;
  marketHours?: number;
};

const FIELDS: Record<number, keyof StreamTick> = {
  1: "id", 2: "price", 3: "time", 7: "marketHours", 8: "changePercent", 9: "dayVolume", 10: "dayHigh", 11: "dayLow", 12: "change", 16: "previousClose",
};
const FLOAT32 = new Set([2, 8, 10, 11, 12, 16]);
const ZIGZAG = new Set([3, 9]);

/** Minimal protobuf reader for the PricingData message. Unknown fields are skipped. */
export function decodePricing(buf: Uint8Array): StreamTick | null {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let i = 0;
  const out: Partial<StreamTick> = {};
  const varint = (): bigint => {
    let result = 0n;
    let shift = 0n;
    for (;;) {
      if (i >= buf.length) throw new Error("truncated varint");
      const b = buf[i++];
      result |= BigInt(b & 0x7f) << shift;
      if (!(b & 0x80)) return result;
      shift += 7n;
      if (shift > 70n) throw new Error("varint too long");
    }
  };
  try {
    while (i < buf.length) {
      const key = Number(varint());
      const field = key >>> 3;
      const wire = key & 7;
      const name = FIELDS[field];
      if (wire === 0) {
        const v = varint();
        if (!name) continue;
        const n = ZIGZAG.has(field) ? Number((v >> 1n) ^ -(v & 1n)) : Number(v);
        (out as Record<string, unknown>)[name] = n;
      } else if (wire === 5) {
        if (i + 4 > buf.length) return null;
        if (name && FLOAT32.has(field)) (out as Record<string, unknown>)[name] = view.getFloat32(i, true);
        i += 4;
      } else if (wire === 1) {
        i += 8;
      } else if (wire === 2) {
        const len = Number(varint());
        if (i + len > buf.length) return null;
        if (field === 1) out.id = new TextDecoder().decode(buf.subarray(i, i + len));
        i += len;
      } else {
        return null;
      }
    }
  } catch {
    return null;
  }
  return out.id ? (out as StreamTick) : null;
}

export function decodeMessage(raw: string): StreamTick | null {
  let b64 = raw;
  if (raw.startsWith("{")) {
    try {
      const msg = JSON.parse(raw) as { message?: unknown };
      if (typeof msg.message !== "string") return null;
      b64 = msg.message;
    } catch {
      return null;
    }
  }
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
    return decodePricing(bytes);
  } catch {
    return null;
  }
}

const URL_V2 = "wss://streamer.finance.yahoo.com/?version=2";

/** One socket per tab. Reconnects with backoff and gives up after repeated failures. */
export class YahooStream {
  private ws: WebSocket | null = null;
  private wanted = new Set<string>();
  private failures = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  lastTickAt = 0;
  disabled = false;

  constructor(private onTick: (t: StreamTick) => void) {}

  setSymbols(symbols: string[]) {
    const next = new Set(symbols);
    const added = symbols.filter((s) => !this.wanted.has(s));
    const removed = [...this.wanted].filter((s) => !next.has(s));
    this.wanted = next;
    if (this.disabled) return;
    if (!this.ws) return this.connect();
    if (this.ws.readyState === WebSocket.OPEN) {
      if (added.length) this.ws.send(JSON.stringify({ subscribe: added }));
      if (removed.length) this.ws.send(JSON.stringify({ unsubscribe: removed }));
    }
  }

  get healthy() {
    return !this.disabled && this.ws?.readyState === WebSocket.OPEN && Date.now() - this.lastTickAt < 45_000;
  }

  private connect() {
    if (this.disabled || !this.wanted.size || typeof WebSocket === "undefined") return;
    try {
      this.ws = new WebSocket(URL_V2);
    } catch {
      return this.fail();
    }
    const ws = this.ws;
    ws.onopen = () => {
      this.failures = 0;
      ws.send(JSON.stringify({ subscribe: [...this.wanted] }));
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      const tick = decodeMessage(ev.data);
      if (tick && tick.price != null && Number.isFinite(tick.price)) {
        this.lastTickAt = Date.now();
        this.onTick(tick);
      }
    };
    ws.onclose = () => {
      if (this.ws === ws) {
        this.ws = null;
        this.fail();
      }
    };
    ws.onerror = () => ws.close();
  }

  private fail() {
    this.failures++;
    if (this.failures >= 4) {
      this.disabled = true; // polling keeps everything working
      return;
    }
    if (this.retry) clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), 2000 * 2 ** this.failures);
  }

  pause() {
    this.ws?.close();
    this.ws = null;
  }

  resume() {
    if (!this.ws && !this.disabled) this.connect();
  }
}
