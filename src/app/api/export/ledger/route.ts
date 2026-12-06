import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { cashLedger } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { csvResponse, toCsv } from "@/lib/csv";

/** The signed-in user's cash ledger (credits, trades, conversions) as a CSV. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response("Please log in.", { status: 401 });
  const rows = await (await getDb()).select().from(cashLedger).where(eq(cashLedger.userId, user.id)).orderBy(desc(cashLedger.createdAt));
  const csv = toCsv(
    ["Date (UTC)", "Type", "Amount", "Balance after", "Currency", "Note"],
    rows.map((r) => [r.createdAt.toISOString().replace("T", " ").slice(0, 19), r.kind, (r.amountCents / 100).toFixed(2), (r.balanceAfterCents / 100).toFixed(2), r.currency, r.note]),
  );
  return csvResponse(csv, `tradesage-cash-ledger-${new Date().toISOString().slice(0, 10)}.csv`);
}
