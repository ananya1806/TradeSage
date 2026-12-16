import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/test/db";
import type { Db } from "@/db";
import { createDynamoQuoteCache, maxAgeFromEnv, type SharedQuoteCache } from "./quote-cache";
import type { Quote } from "./types";

const quote = (symbol: string, price: number): Quote => ({
  symbol,
  name: symbol,
  exchange: "TEST",
  type: "EQUITY",
  currency: "USD",
  price,
  prevClose: price,
  change: 0,
  changePct: 0,
  open: null,
  dayHigh: null,
  dayLow: null,
  volume: null,
  week52High: null,
  week52Low: null,
  marketState: "open",
  marketTime: 1_700_000_000_000,
  asOf: 1_700_000_000_000,
  source: "live",
});

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("DynamoDB quote cache", () => {
  it("returns what was stored, nulls included", async () => {
    const cache = createDynamoQuoteCache(db);
    await cache.put(quote("ABCD", 12.5));
    expect(await cache.get("ABCD")).toEqual(quote("ABCD", 12.5));
  });

  it("misses for a symbol it has never seen", async () => {
    expect(await createDynamoQuoteCache(db).get("NOPE")).toBeNull();
  });

  it("misses once the stored quote is older than the freshness window", async () => {
    let t = 1_800_000_000_000;
    const cache = createDynamoQuoteCache(db, { maxAgeMs: 90_000, now: () => t });
    await cache.put(quote("ABCD", 10));
    t += 90_000;
    expect(await cache.get("ABCD")).not.toBeNull(); // exactly at the limit is still fresh
    t += 1;
    expect(await cache.get("ABCD")).toBeNull();
  });

  it("keeps the latest write for a symbol and keeps symbols apart", async () => {
    const cache = createDynamoQuoteCache(db);
    await cache.put(quote("AAAA", 1));
    await cache.put(quote("BBBB", 2));
    await cache.put(quote("AAAA", 3));
    expect((await cache.get("AAAA"))?.price).toBe(3);
    expect((await cache.get("BBBB"))?.price).toBe(2);
  });

  it("uses a 90 second window unless configured", () => {
    expect(maxAgeFromEnv()).toBe(90_000);
    vi.stubEnv("QUOTE_CACHE_MAX_AGE_SECONDS", "30");
    expect(maxAgeFromEnv()).toBe(30_000);
    vi.stubEnv("QUOTE_CACHE_MAX_AGE_SECONDS", "junk");
    expect(maxAgeFromEnv()).toBe(90_000);
  });
});

const chart = (price: number) => ({
  chart: {
    result: [{ meta: { symbol: "X", currency: "USD", regularMarketPrice: price, chartPreviousClose: 9, instrumentType: "EQUITY", regularMarketTime: 1_700_000_000, currentTradingPeriod: {} }, timestamp: [1_700_000_000], indicators: { quote: [{ open: [1], high: [2], low: [1], close: [price], volume: [5] }] } }],
    error: null,
  },
});

/** A fresh copy of the market module, as a separate Lambda instance would have, with its own feed. */
async function instance(shared: SharedQuoteCache | null, feed: () => Response) {
  vi.resetModules();
  const fetchMock = vi.fn(async () => feed());
  vi.stubGlobal("fetch", fetchMock);
  const market = await import("./index");
  const sc = await import("./shared-cache");
  sc.setSharedQuoteCache(shared);
  return { getQuote: market.getQuote, fetchMock };
}
const priced = (price: number) => () => new Response(JSON.stringify(chart(price)), { status: 200 });

describe("getQuote with the shared cache", () => {
  it("lets a second instance reuse the first one's price without calling the feed", async () => {
    const shared = createDynamoQuoteCache(db);
    const a = await instance(shared, priced(10));
    expect((await a.getQuote("ABCD")).price).toBe(10);
    expect(a.fetchMock).toHaveBeenCalledTimes(1);

    const b = await instance(shared, priced(99)); // its feed would say 99, but it should never be asked
    expect((await b.getQuote("ABCD")).price).toBe(10);
    expect(b.fetchMock).not.toHaveBeenCalled();
  });

  it("goes back to the feed once the shared price is too old, and refreshes the cache", async () => {
    let t = Date.now();
    const shared = createDynamoQuoteCache(db, { maxAgeMs: 90_000, now: () => t });
    const a = await instance(shared, priced(10));
    await a.getQuote("ABCD");

    t += 91_000;
    const b = await instance(shared, priced(20));
    expect((await b.getQuote("ABCD")).price).toBe(20);
    expect(b.fetchMock).toHaveBeenCalledTimes(1);

    const c = await instance(shared, priced(30));
    expect((await c.getQuote("ABCD")).price).toBe(20); // the refreshed entry is now shared
    expect(c.fetchMock).not.toHaveBeenCalled();
  });

  it("answers from the shared cache when the feed is down", async () => {
    const shared = createDynamoQuoteCache(db);
    await shared.put(quote("ABCD", 42));
    const down = await instance(shared, () => new Response("down", { status: 503 }));
    expect((await down.getQuote("ABCD")).price).toBe(42);
    expect(down.fetchMock).not.toHaveBeenCalled();
  });

  it("never lets a failing shared cache break a quote", async () => {
    const broken: SharedQuoteCache = { get: async () => { throw new Error("table unavailable"); }, put: async () => { throw new Error("table unavailable"); } };
    const a = await instance(broken, priced(15));
    expect((await a.getQuote("ABCD")).price).toBe(15);
  });

  it("does not let a hanging shared cache hold a quote up for long", async () => {
    const hanging: SharedQuoteCache = { get: () => new Promise(() => {}), put: async () => {} };
    const a = await instance(hanging, priced(16));
    const started = Date.now();
    expect((await a.getQuote("ABCD")).price).toBe(16);
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it("never shares a simulated fallback price", async () => {
    const put = vi.fn(async () => {});
    const spy: SharedQuoteCache = { get: async () => null, put };
    const a = await instance(spy, () => new Response("down", { status: 503 }));
    expect((await a.getQuote("AAPL")).source).toBe("simulated"); // in the built-in catalog, so it gets a labelled simulation
    expect(put).not.toHaveBeenCalled();
  });

  it("reports hits, misses and feed calls as metrics when running on Lambda", async () => {
    vi.stubEnv("EMF_METRICS", "on");
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => void lines.push(String(line)));
    const names = () => lines.filter((l) => l.startsWith("{")).map((l) => JSON.parse(l)).filter((j) => j._aws).map((j) => j._aws.CloudWatchMetrics[0].Metrics[0].Name as string);

    const shared = createDynamoQuoteCache(db);
    const a = await instance(shared, priced(10));
    await a.getQuote("ABCD");
    expect(names()).toEqual(["QuoteSharedMiss", "QuoteUpstreamFetch"]);

    const b = await instance(shared, priced(10));
    await b.getQuote("ABCD");
    await b.getQuote("ABCD");
    expect(names()).toEqual(["QuoteSharedMiss", "QuoteUpstreamFetch", "QuoteSharedHit", "QuoteLocalHit"]);
  });
});
