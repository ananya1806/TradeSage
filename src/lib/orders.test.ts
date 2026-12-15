import { beforeEach, describe, expect, it } from "vitest";
import { listPositions, listTrades } from "./store";
import { getAccount, getLedger } from "./wallet";
import type { Db } from "@/db";
import { createTestDb, createTestUser, fixedFx, fixedQuote } from "@/test/db";
import { executeTrade } from "./trading";
import { cancelOrder, fillOrder, getOrder, matchOrders, OrderError, placeBracket, placeOrder, shouldTrigger } from "./orders";
import { TradeError } from "./trading";
import { evaluateAlerts, putAlert } from "./alerts";

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

describe("order triggers", () => {
  it("follows exchange semantics", () => {
    expect(shouldTrigger({ side: "buy", type: "limit", triggerPrice: 100 }, 99)).toBe(true);
    expect(shouldTrigger({ side: "buy", type: "limit", triggerPrice: 100 }, 101)).toBe(false);
    expect(shouldTrigger({ side: "sell", type: "limit", triggerPrice: 100 }, 101)).toBe(true);
    expect(shouldTrigger({ side: "buy", type: "stop", triggerPrice: 100 }, 101)).toBe(true);
    expect(shouldTrigger({ side: "sell", type: "stop", triggerPrice: 100 }, 99)).toBe(true);
    expect(shouldTrigger({ side: "sell", type: "stop", triggerPrice: 100 }, 101)).toBe(false);
  });
});

describe("pending orders", () => {
  it("rests a limit buy, then fills it once at the trigger and never twice", async () => {
    const userId = await createTestUser(db, 1_000_000);
    const o = await placeOrder(db, { userId, symbol: "AAPL", side: "buy", type: "limit", quantity: 2, triggerPrice: 90 }, fixedQuote(100));
    expect(o.status).toBe("open");
    const results = await Promise.all([fillOrder(db, o, 90, fixedQuote(90)), fillOrder(db, o, 90, fixedQuote(90))]);
    expect(results.sort()).toEqual(["filled", "skipped"]);
    const [pos] = await listPositions(db, userId);
    expect(pos.quantity).toBe(2);
  });

  it("fills a marketable limit immediately", async () => {
    const userId = await createTestUser(db, 1_000_000);
    const o = await placeOrder(db, { userId, symbol: "AAPL", side: "buy", type: "limit", quantity: 1, triggerPrice: 110 }, fixedQuote(100));
    expect(o.status).toBe("filled");
  });

  it("rejects sell orders larger than the holding (no shorting)", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await expect(placeOrder(db, { userId, symbol: "AAPL", side: "sell", type: "limit", quantity: 1, triggerPrice: 200 }, fixedQuote(100))).rejects.toBeInstanceOf(OrderError);
  });

  it("brackets are one-cancels-other", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await executeTrade(db, { userId, symbol: "AAPL", side: "buy", quantity: 10 }, fixedQuote(100), fixedFx);
    const [sl, tp] = await placeBracket(db, { userId, symbol: "AAPL", quantity: 10, stopLoss: 90, takeProfit: 120 }, fixedQuote(100));
    expect(sl.ocoGroup).toBe(tp.ocoGroup);
    expect(await fillOrder(db, tp, 121, fixedQuote(121))).toBe("filled");
    const after = await getOrder(db, userId, sl.id);
    expect(after?.status).toBe("cancelled");
  });

  it("marks orders rejected when funds are gone at fill time", async () => {
    const userId = await createTestUser(db, 10_000);
    const o = await placeOrder(db, { userId, symbol: "AAPL", side: "buy", type: "limit", quantity: 1, triggerPrice: 90 }, fixedQuote(100));
    await executeTrade(db, { userId, symbol: "MSFT", side: "buy", quantity: 1, }, fixedQuote(95), fixedFx);
    expect(await fillOrder(db, o, 90, fixedQuote(90))).toBe("rejected");
  });

  it("cancels only your own open orders", async () => {
    const a = await createTestUser(db, 1_000_000);
    const b = await createTestUser(db, 1_000_000);
    const o = await placeOrder(db, { userId: a, symbol: "AAPL", side: "buy", type: "limit", quantity: 1, triggerPrice: 50 }, fixedQuote(100));
    expect(await cancelOrder(db, b, o.id)).toBe(false);
    expect(await cancelOrder(db, a, o.id)).toBe(true);
  });
});

describe("market hours (after-market orders)", () => {
  it("refuses instant fills while the market is closed", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await expect(executeTrade(db, { userId, symbol: "AAPL", side: "buy", quantity: 1 }, fixedQuote(100, { closed: true }), fixedFx)).rejects.toMatchObject({ code: "MARKET_CLOSED" });
    await expect(executeTrade(db, { userId, symbol: "AAPL", side: "buy", quantity: 1 }, fixedQuote(100, { closed: true }), fixedFx)).rejects.toBeInstanceOf(TradeError);
  });
  it("queues a market order while closed and fills it at the first open-session price", async () => {
    const userId = await createTestUser(db, 1_000_000);
    const o = await placeOrder(db, { userId, symbol: "AAPL", side: "buy", type: "market", quantity: 2, triggerPrice: 0 }, fixedQuote(100, { closed: true }));
    expect(o.status).toBe("open");
    expect(await matchOrders(db, new Map([["AAPL", await fixedQuote(105, { closed: true })("AAPL")]]))).toBe(0);
    expect(await matchOrders(db, new Map([["AAPL", await fixedQuote(103)("AAPL")]]))).toBe(1);
    const [pos] = await listPositions(db, userId);
    expect(pos).toMatchObject({ quantity: 2, costNative: 206 });
  });
  it("does not trigger limit orders on a closed market's stale price", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await placeOrder(db, { userId, symbol: "AAPL", side: "buy", type: "limit", quantity: 1, triggerPrice: 110 }, fixedQuote(100, { closed: true }));
    expect(await matchOrders(db, new Map([["AAPL", await fixedQuote(100, { closed: true })("AAPL")]]))).toBe(0);
  });
});

describe("alerts", () => {
  it("fires once when the price crosses", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await putAlert(db, { id: crypto.randomUUID(), userId, symbol: "AAPL", condition: "above", price: 110, note: null, status: "active", triggeredPrice: null, triggeredAt: null, seen: false, createdAt: new Date() });
    const q = await fixedQuote(105)("AAPL");
    expect(await evaluateAlerts(db, new Map([["AAPL", q]]))).toBe(0);
    const q2 = await fixedQuote(111)("AAPL");
    expect(await evaluateAlerts(db, new Map([["AAPL", q2]]))).toBe(1);
    expect(await evaluateAlerts(db, new Map([["AAPL", q2]]))).toBe(0);
  });
});
