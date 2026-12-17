import type { Db } from "@/db";
import { getQuotes } from "./market";
import type { Quote } from "./market/types";
import { matchOrders } from "./orders";
import { evaluateAlerts } from "./alerts";
import { emailFiredAlert } from "./alertEmail";

/**
 * Fetches quotes and, as a side effect, fills any triggered orders and fires alerts for those
 * symbols. Used by the shared quotes API so matching piggybacks on traffic that already exists.
 * An alert fired here is emailed here too: once it is marked triggered the scheduled job skips it.
 */
export async function quotesWithEvents(db: Db, symbols: string[]): Promise<Map<string, Quote>> {
  const quotes = await getQuotes(symbols);
  try {
    await matchOrders(db, quotes);
    await evaluateAlerts(db, quotes, (a, price) => emailFiredAlert(db, a, price).then(() => undefined));
  } catch (e) {
    console.error("order/alert matching failed", e);
  }
  return quotes;
}
