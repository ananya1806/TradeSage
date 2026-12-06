import { getQuotes } from "./market";
import { toLive, type LiveQuote } from "./liveTypes";

/** Quotes for a server render, in the compact shape client components expect. */
export async function liveQuotes(symbols: string[]): Promise<Record<string, LiveQuote>> {
  const map = await getQuotes(symbols);
  return Object.fromEntries([...map.entries()].map(([s, q]) => [s, toLive(q)]));
}
