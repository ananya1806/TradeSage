import { beforeEach, describe, expect, it } from "vitest";
import { listPositions, listTrades } from "./store";
import { getAccount, getLedger } from "./wallet";
import type { Db } from "@/db";
import { createTestDb, createTestUser, fixedFx, fixedQuote } from "@/test/db";
import { executeTrade, TradeError } from "./trading";
import { adjustCredits, changeAccountCurrency, getNetDepositsCents, refillTo } from "./wallet";

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

const cash = async (userId: string) => (await getAccount(db, userId)).cashCents;
const trade = (userId: string, symbol: string, side: "buy" | "sell", quantity: number, price: number, opts: Parameters<typeof fixedQuote>[1] = {}) =>
  executeTrade(db, { userId, symbol, side, quantity }, fixedQuote(price, opts), fixedFx);

describe("executeTrade", () => {
  it("buys shares, debits cash, and writes trade + ledger rows", async () => {
    const userId = await createTestUser(db, 1_000_000); // $10,000
    const r = await trade(userId, "aapl", "buy", 10, 150);
    expect(r.totalCents).toBe(150_000);
    expect(await cash(userId)).toBe(850_000);
    const [pos] = await listPositions(db, userId);
    expect(pos).toMatchObject({ symbol: "AAPL", quantity: 10, costBasisCents: 150_000, costNative: 1500, currency: "USD" });
    const ledger = await getLedger(db, userId);
    expect(ledger.find((l) => l.kind === "trade_buy")?.balanceAfterCents).toBe(850_000);
  });

  it("accumulates cost basis across buys", async () => {
    const userId = await createTestUser(db, 10_000_000);
    await trade(userId, "MSFT", "buy", 10, 100);
    await trade(userId, "MSFT", "buy", 30, 200);
    const [pos] = await listPositions(db, userId);
    expect(pos.quantity).toBe(40);
    expect(pos.costBasisCents / pos.quantity).toBe(17_500);
  });

  it("converts foreign instruments into the account currency", async () => {
    const userId = await createTestUser(db, 1_000_000); // $10,000 USD account
    // 10 shares at ₹2,000 = ₹20,000 = $250 at 80 INR/USD
    const r = await trade(userId, "RELIANCE.NS", "buy", 10, 2000, { currency: "INR" });
    expect(r.fxRate).toBeCloseTo(1 / 80);
    expect(r.totalCents).toBe(25_000);
    expect(await cash(userId)).toBe(975_000);
  });

  it("supports INR accounts trading US stocks", async () => {
    const userId = await createTestUser(db, 1_000_000, "INR"); // $10,000 -> ₹800,000
    expect(await cash(userId)).toBe(80_000_000);
    const r = await trade(userId, "AAPL", "buy", 1, 100);
    expect(r.totalCents).toBe(800_000); // $100 = ₹8,000
    expect(r.accountCurrency).toBe("INR");
  });

  it("allows fractional crypto but whole shares only for stocks", async () => {
    const userId = await createTestUser(db, 10_000_000);
    const r = await trade(userId, "BTC-USD", "buy", 0.015, 60_000, { type: "CRYPTO" });
    expect(r.totalCents).toBe(90_000);
    await expect(trade(userId, "AAPL", "buy", 1.5, 100)).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
    const s = await trade(userId, "BTC-USD", "sell", 0.005, 66_000, { type: "CRYPTO" });
    expect(s.realizedPnlCents).toBe(3_000); // sold 1/3 for $330 against $300 cost
    const [pos] = await listPositions(db, userId);
    expect(pos.quantity).toBeCloseTo(0.01);
  });

  it("refuses to trade indices", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await expect(trade(userId, "^GSPC", "buy", 1, 5000, { type: "INDEX" })).rejects.toMatchObject({ code: "NOT_TRADABLE" });
  });

  it("rejects a buy that exceeds cash and changes nothing", async () => {
    const userId = await createTestUser(db, 100_000);
    await expect(trade(userId, "NVDA", "buy", 11, 100)).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    expect(await cash(userId)).toBe(100_000);
    expect(await listTrades(db, userId)).toHaveLength(0);
  });

  it("sells shares and books realised P&L against proportional cost", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await trade(userId, "TSLA", "buy", 10, 100);
    const r = await trade(userId, "TSLA", "sell", 4, 120);
    expect(r.realizedPnlCents).toBe(8_000);
    expect(await cash(userId)).toBe(1_000_000 - 100_000 + 48_000);
    const [pos] = await listPositions(db, userId);
    expect(pos).toMatchObject({ quantity: 6, costBasisCents: 60_000 });
  });

  it("deletes the position when fully sold", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await trade(userId, "KO", "buy", 5, 60);
    await trade(userId, "KO", "sell", 5, 50);
    expect(await listPositions(db, userId)).toHaveLength(0);
  });

  it("rejects overselling and selling what you do not own", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await trade(userId, "KO", "buy", 5, 60);
    await expect(trade(userId, "KO", "sell", 6, 60)).rejects.toMatchObject({ code: "INSUFFICIENT_SHARES" });
    await expect(trade(userId, "PEP", "sell", 1, 60)).rejects.toMatchObject({ code: "INSUFFICIENT_SHARES" });
  });

  it("validates symbol and quantity", async () => {
    const userId = await createTestUser(db, 1_000_000);
    for (const quantity of [0, -3, Number.NaN, 1e12]) {
      await expect(trade(userId, "AAPL", "buy", quantity, 1)).rejects.toBeInstanceOf(TradeError);
    }
    await expect(trade(userId, "DROP TABLE", "buy", 1, 1)).rejects.toMatchObject({ code: "INVALID_SYMBOL" });
  });

  it("never overspends under concurrent orders", async () => {
    const userId = await createTestUser(db, 500_000); // $5,000 buys exactly 5 lots of $1,000
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => trade(userId, "AAPL", "buy", 10, 100)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(await cash(userId)).toBe(0);
    const [pos] = await listPositions(db, userId);
    expect(pos.quantity).toBe(50);
  });

  it("never oversells under concurrent orders", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await trade(userId, "AAPL", "buy", 10, 10);
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => trade(userId, "AAPL", "sell", 4, 10)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const [pos] = await listPositions(db, userId);
    expect(pos.quantity).toBe(2);
  });
});

describe("executeTrade idempotency", () => {
  const withId = (userId: string, requestId: string, symbol = "AAPL", side: "buy" | "sell" = "buy", quantity = 10) =>
    executeTrade(db, { userId, symbol, side, quantity, requestId }, fixedQuote(100), fixedFx);

  it("returns the first result for a repeated request and trades only once", async () => {
    const userId = await createTestUser(db, 1_000_000);
    const first = await withId(userId, "req-aaaa-0001");
    const second = await withId(userId, "req-aaaa-0001");
    expect(first.replayed).toBeUndefined();
    expect(second).toMatchObject({ id: first.id, totalCents: first.totalCents, cashAfterCents: first.cashAfterCents, replayed: true });
    expect(await cash(userId)).toBe(1_000_000 - first.totalCents);
    expect(await listTrades(db, userId)).toHaveLength(1);
  });

  it("trades exactly once when the same request arrives many times in parallel", async () => {
    const userId = await createTestUser(db, 1_000_000);
    const results = await Promise.all(Array.from({ length: 12 }, () => withId(userId, "req-par-0001")));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await listTrades(db, userId)).toHaveLength(1);
    expect(await cash(userId)).toBe(1_000_000 - 100_000);
  });

  it("treats different request ids as different orders", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await withId(userId, "req-aaaa-0001");
    await withId(userId, "req-aaaa-0002");
    expect(await listTrades(db, userId)).toHaveLength(2);
    expect(await cash(userId)).toBe(1_000_000 - 200_000);
  });

  it("refuses to reuse a request id for a different order, and changes nothing", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await withId(userId, "req-aaaa-0001", "AAPL", "buy", 10);
    await expect(withId(userId, "req-aaaa-0001", "AAPL", "buy", 11)).rejects.toMatchObject({ code: "REQUEST_REUSED" });
    await expect(withId(userId, "req-aaaa-0001", "MSFT", "buy", 10)).rejects.toMatchObject({ code: "REQUEST_REUSED" });
    expect(await listTrades(db, userId)).toHaveLength(1);
  });

  it("scopes request ids to the user", async () => {
    const a = await createTestUser(db, 1_000_000);
    const b = await createTestUser(db, 1_000_000);
    await withId(a, "req-same-0001");
    const r = await withId(b, "req-same-0001");
    expect(r.replayed).toBeUndefined();
    expect(await listTrades(db, b)).toHaveLength(1);
  });

  it("does not store a request that failed, so it can be retried", async () => {
    const userId = await createTestUser(db, 5_000); // $50: cannot afford 10 x $100
    await expect(withId(userId, "req-fail-0001")).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    await adjustCredits(db, { userId, actorId: userId, amountCents: 1_000_000, originalCurrency: "USD", originalCents: 1_000_000, note: "top up" });
    const r = await withId(userId, "req-fail-0001");
    expect(r.replayed).toBeUndefined();
    expect(await listTrades(db, userId)).toHaveLength(1);
  });

  it("rejects a malformed request id", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await expect(withId(userId, "short")).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(withId(userId, "has spaces in it!")).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(await listTrades(db, userId)).toHaveLength(0);
  });

  it("still enforces the funds check on a replay-free first attempt under concurrency", async () => {
    const userId = await createTestUser(db, 500_000); // five $1,000 lots
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => withId(userId, `req-conc-${String(i).padStart(4, "0")}`)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(await cash(userId)).toBe(0);
  });
});

describe("executeTrade refuses unreliable data (announced fix for audit defects 1 and 3)", () => {
  const simulated = async (symbol: string) => ({ ...(await fixedQuote(100)(symbol)), source: "simulated" as const });

  it("refuses to trade at a simulated price and changes nothing", async () => {
    const userId = await createTestUser(db, 1_000_000);
    const err = await executeTrade(db, { userId, symbol: "AAPL", side: "buy", quantity: 1 }, simulated, fixedFx).catch((e) => e);
    expect(err).toBeInstanceOf(TradeError);
    expect(err.code).toBe("PRICE_UNAVAILABLE");
    expect(await cash(userId)).toBe(1_000_000);
    expect(await listPositions(db, userId)).toHaveLength(0);
  });

  it("refuses a cross-currency trade on a fallback exchange rate, but not a same-currency one", async () => {
    const userId = await createTestUser(db, 1_000_000);
    const approximate = async () => ({ rate: 80, live: false });
    const err = await executeTrade(db, { userId, symbol: "TCS.NS", side: "buy", quantity: 1 }, fixedQuote(100, { currency: "INR" }), approximate).catch((e) => e);
    expect(err).toBeInstanceOf(TradeError);
    expect(err.code).toBe("FX_UNAVAILABLE");
    expect(await cash(userId)).toBe(1_000_000);
    const sameCurrency = await executeTrade(db, { userId, symbol: "AAPL", side: "buy", quantity: 1 }, fixedQuote(100), async () => ({ rate: 1, live: false }));
    expect(sameCurrency.totalCents).toBe(10_000);
  });
});

describe("wallet", () => {
  it("records admin grants and refills with consistent balances", async () => {
    const userId = await createTestUser(db, 100_000);
    await adjustCredits(db, { userId, actorId: userId, amountCents: 108_000, originalCurrency: "EUR", originalCents: 100_000, note: "promo" });
    expect(await cash(userId)).toBe(208_000);
    await expect(adjustCredits(db, { userId, actorId: userId, amountCents: -999_999_999, originalCurrency: "USD", originalCents: -999_999_999, note: "" })).rejects.toThrow(/negative/);
    await refillTo(db, { userId, actorId: userId, targetCents: 50_000, note: "reset" });
    expect(await cash(userId)).toBe(50_000);
    const ledger = await getLedger(db, userId);
    expect(ledger.find((l) => l.kind === "admin_grant")).toMatchObject({ currency: "USD", originalCurrency: "EUR", originalAmountCents: 100_000 });
    expect(await getNetDepositsCents(db, userId)).toBe(50_000);
  });

  it("switches account currency only when flat, and resets the P&L baseline", async () => {
    const userId = await createTestUser(db, 1_000_000);
    await trade(userId, "AAPL", "buy", 1, 100);
    await expect(changeAccountCurrency(db, userId, "INR", fixedFx)).rejects.toThrow(/Close all positions/);
    await trade(userId, "AAPL", "sell", 1, 110);
    await changeAccountCurrency(db, userId, "INR", fixedFx);
    const acct = await getAccount(db, userId);
    expect(acct).toMatchObject({ currency: "INR", cashCents: 1_001_000 * 80 });
    expect(await getNetDepositsCents(db, userId)).toBe(1_001_000 * 80);
  });
});
