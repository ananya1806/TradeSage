import { NextResponse } from "next/server";
import { edgeCache } from "@/lib/http";
import { getHistoryRange, normalizeSymbol } from "@/lib/market";
import { findScenario } from "@/lib/scenarios";

export const maxDuration = 30;

/** Daily history of any one symbol over a scenario's dates, so players can trade companies beyond the preset list. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const s = findScenario(url.searchParams.get("id") ?? "");
  const symbol = normalizeSymbol(url.searchParams.get("s") ?? "");
  if (!s || !symbol) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const { candles, source } = await getHistoryRange(symbol, s.from, s.to);
  if (source !== "live" || candles.length < 5) return NextResponse.json({ error: "No price history for this symbol in that period." }, { status: 404 });
  return NextResponse.json({ candles, source }, { headers: edgeCache(2_592_000, 86_400) });
}
