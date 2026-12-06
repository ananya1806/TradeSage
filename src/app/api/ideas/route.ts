import { NextResponse } from "next/server";
import { edgeCache } from "@/lib/http";
import { MARKETS, type MarketId } from "@/lib/market";
import { computeIdeas } from "@/lib/ideas";

export const maxDuration = 60;

export async function GET(req: Request) {
  const m = new URL(req.url).searchParams.get("m") ?? "US";
  const market = MARKETS.find((x) => x.id === m && x.id !== "FX");
  if (!market) return NextResponse.json({ error: "unknown market" }, { status: 400 });
  return NextResponse.json(await computeIdeas(market.id as MarketId), { headers: edgeCache(3600, 7200) });
}
