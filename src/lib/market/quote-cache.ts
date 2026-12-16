import type { Db } from "@/db";
import { getItem, putItem } from "@/db/dynamo";
import type { Quote } from "./types";

/**
 * The cache every Lambda instance shares, so a hot symbol costs one call to the price feed per
 * freshness window instead of one per instance every few seconds. It is best effort: callers treat
 * any error as a miss, and only real (live) quotes are ever stored.
 */
export type SharedQuoteCache = {
  /** A stored quote no older than the freshness window, else null. */
  get(symbol: string): Promise<Quote | null>;
  put(quote: Quote): Promise<void>;
};

/** Per the architecture: a quote older than 90 seconds is fetched again. Override with QUOTE_CACHE_MAX_AGE_SECONDS. */
export const DEFAULT_MAX_AGE_MS = 90_000;
/** DynamoDB's TTL is only garbage collection (it can lag); freshness is checked in code. */
const CLEANUP_AFTER_SECONDS = 3_600;

type Stored = { symbol: string; quote: Quote; fetchedAt: number };

export function maxAgeFromEnv(): number {
  const s = Number(process.env.QUOTE_CACHE_MAX_AGE_SECONDS);
  return Number.isFinite(s) && s > 0 ? s * 1000 : DEFAULT_MAX_AGE_MS;
}

export function createDynamoQuoteCache(db: Db, opts: { maxAgeMs?: number; now?: () => number } = {}): SharedQuoteCache {
  const maxAgeMs = opts.maxAgeMs ?? maxAgeFromEnv();
  const now = opts.now ?? Date.now;
  return {
    async get(symbol) {
      // Eventually consistent read: half the cost, and the age check below makes staleness harmless.
      const item = await getItem<Stored>(db, "quoteCache", { symbol });
      if (!item?.quote || typeof item.fetchedAt !== "number") return null;
      return now() - item.fetchedAt <= maxAgeMs ? item.quote : null;
    },
    async put(quote) {
      const at = now();
      await putItem(db, "quoteCache", { symbol: quote.symbol, quote, fetchedAt: at, expiresAt: Math.floor(at / 1000) + CLEANUP_AFTER_SECONDS });
    },
  };
}
