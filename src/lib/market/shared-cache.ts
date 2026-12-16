import type { SharedQuoteCache } from "./quote-cache";

/**
 * Where getQuote finds the shared cache. It switches itself on when the app is configured with a
 * DynamoDB table prefix (TABLE_PREFIX, so on AWS and against DynamoDB Local) and QUOTE_CACHE is not
 * "off"; with no prefix, as in unit tests of the market code, there is no shared cache and nothing
 * changes. The DynamoDB code is imported on first use so this module stays light.
 */
let current: SharedQuoteCache | null | undefined; // undefined = not decided yet

export async function sharedQuoteCache(): Promise<SharedQuoteCache | null> {
  if (current !== undefined) return current;
  if (!process.env.TABLE_PREFIX || process.env.QUOTE_CACHE === "off") return (current = null);
  const [{ createDynamoQuoteCache }, { getDb }] = await Promise.all([import("./quote-cache"), import("@/db")]);
  return (current = createDynamoQuoteCache(await getDb()));
}

/** For tests and tooling: force a cache, or null to disable it. */
export function setSharedQuoteCache(cache: SharedQuoteCache | null | undefined): void {
  current = cache;
}
