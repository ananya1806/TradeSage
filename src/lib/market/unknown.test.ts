import { afterEach, describe, expect, it, vi } from "vitest";

const chart = (price = 10) => ({
  chart: {
    result: [{ meta: { symbol: "X", currency: "USD", regularMarketPrice: price, chartPreviousClose: 9, instrumentType: "EQUITY", regularMarketTime: 1_700_000_000, currentTradingPeriod: {} }, timestamp: [1_700_000_000], indicators: { quote: [{ open: [1], high: [2], low: [1], close: [price], volume: [5] }] } }],
    error: null,
  },
});
const ok = (price?: number) => new Response(JSON.stringify(chart(price)), { status: 200 });
const notFound = () => new Response(JSON.stringify({ chart: { result: null, error: { code: "Not Found", description: "No data found, symbol may be delisted" } } }), { status: 404 });

async function load(impl: (url: string) => Promise<Response>) {
  vi.resetModules();
  const fetchMock = vi.fn((url: string) => impl(String(url)));
  vi.stubGlobal("fetch", fetchMock);
  const mod = await import("./index");
  return { ...mod, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("symbols that do not exist", () => {
  it("are rejected instead of getting simulated prices, and remembered", async () => {
    const { getQuote, SymbolError, fetchMock } = await load(async () => notFound());
    await expect(getQuote("NOOBACKER")).rejects.toMatchObject({ code: "unknown" });
    await expect(getQuote("NOOBACKER")).rejects.toBeInstanceOf(SymbolError);
    expect(fetchMock).toHaveBeenCalledTimes(1); // the second lookup came from the negative cache
  });

  it("have no candles either", async () => {
    const { getCandles } = await load(async () => notFound());
    await expect(getCandles("NOOBACKER", "5m", "1D")).rejects.toMatchObject({ code: "unknown" });
  });

  it("are left out of batch lookups", async () => {
    const { getQuotes } = await load(async (url) => (url.includes("NOOBACKER") ? notFound() : ok(50)));
    const m = await getQuotes(["NOOBACKER", "ABCD"]);
    expect([...m.keys()]).toEqual(["ABCD"]);
  });

  it("do not trip the outage breaker for real symbols", async () => {
    const { getQuote } = await load(async (url) => (url.includes("FAKE") ? notFound() : ok(77)));
    for (const s of ["FAKEA", "FAKEB", "FAKEC", "FAKED", "FAKEE"]) await expect(getQuote(s)).rejects.toMatchObject({ code: "unknown" });
    const q = await getQuote("REAL");
    expect(q.source).toBe("live");
    expect(q.price).toBe(77);
  });
});

describe("when the data source is unreachable", () => {
  it("never invents a price for a symbol outside the catalog", async () => {
    const { getQuote } = await load(async () => {
      throw new Error("network down");
    });
    await expect(getQuote("NOOBACKER")).rejects.toMatchObject({ code: "unavailable" });
  });

  it("still serves the labelled simulation for catalog symbols", async () => {
    const { getQuote } = await load(async () => {
      throw new Error("network down");
    });
    const q = await getQuote("AAPL");
    expect(q.source).toBe("simulated");
  });

  it("keeps showing the last real price instead of failing", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let up = true;
    const { getQuote } = await load(async () => {
      if (!up) throw new Error("network down");
      return ok(42);
    });
    expect((await getQuote("ABCD")).price).toBe(42);
    up = false;
    vi.setSystemTime(Date.now() + 60_000);
    const q = await getQuote("ABCD");
    expect(q.price).toBe(42);
    expect(q.source).toBe("live");
  });
});

describe("the last real price after the feed stops answering", () => {
  it("is not reused once it is older than 90 seconds (announced fix for audit defect 2)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let up = true;
    const { getQuote } = await load(async () => {
      if (!up) throw new Error("network down");
      return ok(42);
    });
    expect((await getQuote("ABCD")).price).toBe(42);
    up = false;
    vi.setSystemTime(Date.now() + 120_000);
    await expect(getQuote("ABCD")).rejects.toMatchObject({ code: "unavailable" });
  });

  it("shows a labelled simulation, never an old real price, for catalog symbols", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let up = true;
    const { getQuote } = await load(async () => {
      if (!up) throw new Error("network down");
      return ok(42);
    });
    expect((await getQuote("AAPL")).source).toBe("live");
    up = false;
    vi.setSystemTime(Date.now() + 120_000);
    expect((await getQuote("AAPL")).source).toBe("simulated");
  });
});

describe("trading an unknown symbol", () => {
  it("is refused with a clear error", async () => {
    vi.resetModules();
    vi.stubGlobal("fetch", async () => notFound());
    const { executeTrade, TradeError } = await import("../trading");
    const { createTestDb, createTestUser } = await import("@/test/db");
    const db = await createTestDb();
    const userId = await createTestUser(db, 1_000_000);
    const err = await executeTrade(db, { userId, symbol: "NOOBACKER", side: "buy", quantity: 1 }).catch((e) => e);
    expect(err).toBeInstanceOf(TradeError);
    expect(err.code).toBe("UNKNOWN_SYMBOL");
  });
});
