import { notFound } from "next/navigation";
import { SymbolError, getQuote } from "./index";

/**
 * Quote for a page about one instrument. A symbol the data source does not recognise renders the
 * 404 page instead of inventing prices; an unreachable source surfaces the error page (retryable).
 */
export async function getQuoteOr404(symbol: string) {
  try {
    return await getQuote(symbol);
  } catch (e) {
    if (e instanceof SymbolError && e.code === "unknown") notFound();
    throw e;
  }
}
