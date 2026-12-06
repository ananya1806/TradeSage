import { NextResponse } from "next/server";
import { edgeCache } from "@/lib/http";
import { searchSymbols } from "@/lib/market";

export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 40);
  if (!q) return NextResponse.json([]);
  return NextResponse.json(await searchSymbols(q), { headers: edgeCache(3600, 86400) });
}
