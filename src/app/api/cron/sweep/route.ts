import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { sweepOpenOrders } from "@/lib/orders";
import { resolveDuePredictions } from "@/lib/predictions";

/**
 * Manual sweep endpoint: fills orders whose trigger was crossed while nobody was online and
 * resolves predictions. Callers must send `Authorization: Bearer $CRON_SECRET`; with no secret set
 * (as on AWS, where EventBridge runs the jobs function instead) it refuses every request.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const db = await getDb();
  const filled = await sweepOpenOrders(db);
  const resolved = await resolveDuePredictions(db);
  return NextResponse.json({ filled, resolved });
}
