import { NextResponse } from "next/server";
import { edgeCache } from "@/lib/http";
import { findScenario } from "@/lib/scenarios";
import { loadScenarioData } from "@/lib/scenarioData";

export const maxDuration = 60;

/** Historical data never changes, so it is cached at the edge for 30 days (when live). */
export async function GET(req: Request) {
  const s = findScenario(new URL(req.url).searchParams.get("id") ?? "");
  if (!s) return NextResponse.json({ error: "unknown scenario" }, { status: 404 });
  const data = await loadScenarioData(s);
  return NextResponse.json(data, { headers: data.source === "live" ? edgeCache(2_592_000, 86_400) : edgeCache(300, 600) });
}
