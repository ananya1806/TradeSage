import { NextResponse } from "next/server";
import { getQuote, normalizeSymbol } from "@/lib/market";
import { dataDelayMinutes } from "@/lib/market/catalog";
import { fetchLiveQuote } from "@/lib/market/live";

/**
 * Diagnostics for "is the price I see the real price, and how late is it?".
 * Calls the data source directly (no caches) and reports how long that took, which source is
 * being shown, the exchange's own timestamp, and the exchange's known data delay.
 * Example: /api/feed-check?s=AAPL
 */
export async function GET(req: Request) {
  const symbol = normalizeSymbol(new URL(req.url).searchParams.get("s") ?? "AAPL");
  if (!symbol) return NextResponse.json({ error: "bad symbol" }, { status: 400 });
  const started = Date.now();
  const rawDirect = await fetchLiveQuote(symbol);
  const direct = rawDirect === "notfound" ? null : rawDirect;
  const fetchMs = Date.now() - started;
  if (rawDirect === "notfound") return NextResponse.json({ symbol, exists: false, verdict: "The data source does not recognise this symbol, so TradeSage will not show or trade it." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  const shared = await getQuote(symbol).catch(() => null);
  if (!shared) return NextResponse.json({ symbol, sourceReachable: !!direct, verdict: "No price could be verified for this symbol right now." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const delay = dataDelayMinutes(symbol);
  return NextResponse.json(
    {
      symbol,
      sourceReachable: !!direct,
      shownSource: shared.source,
      price: shared.price,
      directPrice: direct?.price ?? null,
      marketState: shared.marketState,
      exchangeTime: new Date(shared.marketTime).toISOString(),
      secondsSinceExchangeTime: Math.round((Date.now() - shared.marketTime) / 1000),
      knownExchangeDelayMinutes: delay,
      sourceFetchMs: fetchMs,
      verdict: !direct
        ? "The live data source did not answer from this server, so prices fall back to simulated values."
        : delay > 0
          ? `Reachable. This exchange's free feed is delayed about ${delay} minutes by design.`
          : "Reachable and real-time for this symbol.",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
