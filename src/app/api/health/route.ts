import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getItem } from "@/db/dynamo";

export async function GET() {
  try {
    const db = await getDb();
    // One cheap read proves the table is reachable with this function's permissions.
    await getItem(db, "settings", { key: "health" });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
