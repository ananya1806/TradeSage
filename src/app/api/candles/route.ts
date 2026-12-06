import { NextResponse } from "next/server";
import { edgeCache } from "@/lib/http";
import { SymbolError, getCandles, normalizeSymbol } from "@/lib/market";
import { RANGES, isRange, isTimeframe } from "@/lib/market/types";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = normalizeSymbol(url.searchParams.get("s") ?? "");
  const tf = url.searchParams.get("tf") ?? "1D";
  const range = url.searchParams.get("range");
  if (!symbol || !isTimeframe(tf) || (range && !isRange(range))) return NextResponse.json({ error: "bad request" }, { status: 400 });
  // A range only allows the intervals that make sense for it (no 1-minute bars over five years).
  if (range && isRange(range) && !RANGES[range].intervals.includes(tf)) return NextResponse.json({ error: "interval not available for this range" }, { status: 400 });
  let data: Awaited<ReturnType<typeof getCandles>>;
  try {
    data = await getCandles(symbol, tf, range && isRange(range) ? range : undefined);
  } catch (e) {
    if (!(e instanceof SymbolError)) throw e;
    return NextResponse.json({ error: e.message }, { status: e.code === "unknown" ? 404 : 503, headers: { "Cache-Control": "no-store" } });
  }
  const { candles, source } = data;
  const intraday = tf === "1m" || tf === "5m" || tf === "15m" || tf === "1h";
  return NextResponse.json({ candles, source }, { headers: edgeCache(intraday ? 15 : 600, intraday ? 15 : 3600) });
}
