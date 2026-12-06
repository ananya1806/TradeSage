import { NextResponse } from "next/server";
import { edgeCache } from "@/lib/http";
import { forecast, type AssetClass, type ForecastResult, type HorizonId } from "@/lib/forecast";
import { SymbolError, getCandles, inferType, normalizeSymbol } from "@/lib/market";

const MAX_SYMBOLS = 12;
const TTL_MS = 15 * 60_000;
const MAX_ENTRIES = 300;
const HORIZONS: HorizonId[] = ["1w", "2w", "1m"];

type Entry = { at: number; value: ForecastResult | { error: string } };
const cache = new Map<string, Entry>();

function assetClassOf(symbol: string): AssetClass {
  const t = inferType(symbol);
  if (t === "CRYPTO") return "crypto";
  if (t === "FX") return "fx";
  if (t === "FUTURE") return "future";
  return "equity";
}

/** Computed only when asked for, then reused for 15 minutes; nothing runs at startup. */
async function compute(symbol: string, h: HorizonId): Promise<Entry["value"]> {
  const key = `${symbol}|${h}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  let value: Entry["value"];
  try {
    const { candles, source } = await getCandles(symbol, "1D");
    // Never forecast invented prices.
    if (source !== "live") value = { error: "No real price history for this symbol." };
    else value = forecast(candles, { horizonId: h, assetClass: assetClassOf(symbol) }) ?? { error: "Not enough history to forecast." };
  } catch (e) {
    value = { error: e instanceof SymbolError ? e.message : "Forecast unavailable right now." };
    if (!(e instanceof SymbolError)) return value; // don't cache transient failures
  }
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), value });
  return value;
}

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const h = (sp.get("h") ?? "2w") as HorizonId;
  if (!HORIZONS.includes(h)) return NextResponse.json({ error: "bad horizon" }, { status: 400 });
  const symbols = [...new Set((sp.get("s") ?? "").split(",").map((s) => normalizeSymbol(s)).filter((s): s is string => !!s))].slice(0, MAX_SYMBOLS);
  if (!symbols.length) return NextResponse.json({ error: "no symbols" }, { status: 400 });
  const results = await Promise.all(symbols.map((s) => compute(s, h)));
  return NextResponse.json(Object.fromEntries(symbols.map((s, i) => [s, results[i]])), { headers: edgeCache(600, 1200) });
}
