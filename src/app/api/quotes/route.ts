import { NextResponse } from "next/server";
import { edgeCache } from "@/lib/http";
import { getDb } from "@/db";
import { getQuotes, normalizeSymbol } from "@/lib/market";
import { quotesWithEvents } from "@/lib/marketEvents";
import { toLive } from "@/lib/liveTypes";

const MAX_SYMBOLS = 40;

/**
 * Shared, CDN-cached quote endpoint. Every viewer polling the same symbol set within the cache
 * window is served from the CloudFront edge cache, so function invocations stay flat as users grow.
 * On a cache miss it also fills triggered orders and fires alerts for these symbols.
 */
export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("s") ?? "";
  const symbols = [...new Set(raw.split(",").map((s) => normalizeSymbol(s)).filter((s): s is string => !!s))].slice(0, MAX_SYMBOLS);
  if (!symbols.length) return NextResponse.json({ error: "no symbols" }, { status: 400 });
  let quotes;
  try {
    quotes = await quotesWithEvents(await getDb(), symbols);
  } catch (e) {
    // Prices must keep flowing even if the database is briefly unavailable.
    console.error("quotes: order matching skipped", e);
    quotes = await getQuotes(symbols);
  }
  const body = Object.fromEntries([...quotes.entries()].map(([s, q]) => [s, toLive(q)]));
  return NextResponse.json(body, {
    headers: edgeCache(4, 4),
  });
}
