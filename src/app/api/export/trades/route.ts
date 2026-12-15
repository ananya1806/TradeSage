import { getDb } from "@/db";
import { listTrades } from "@/lib/store";
import { getCurrentUser } from "@/lib/auth";
import { csvResponse, toCsv } from "@/lib/csv";
import { getAccount } from "@/lib/wallet";

/** Every trade the signed-in user has made, as a CSV that opens in Excel or Google Sheets. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response("Please log in.", { status: 401 });
  const db = await getDb();
  const [rows, account] = await Promise.all([listTrades(db, user.id), getAccount(db, user.id)]);
  const csv = toCsv(
    ["Date (UTC)", "Symbol", "Side", "Order type", "Quantity", "Price", "Price currency", "FX rate to account", "Total", "Account currency", "Realised P&L"],
    rows.map((t) => [
      t.createdAt.toISOString().replace("T", " ").slice(0, 19),
      t.symbol,
      t.side,
      t.orderType,
      t.quantity,
      t.price,
      t.currency,
      t.fxRate,
      (t.totalCents / 100).toFixed(2),
      account.currency,
      (t.realizedPnlCents / 100).toFixed(2),
    ]),
  );
  return csvResponse(csv, `tradesage-trades-${new Date().toISOString().slice(0, 10)}.csv`);
}
