import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { createTestDb, createTestUser } from "@/test/db";
import { TradeError } from "./trading";
import { placeTrade, type TradeInvoker } from "./tradeClient";

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});
afterEach(() => vi.unstubAllEnvs());

const input = (userId: string) => ({ userId, symbol: "AAPL", side: "buy" as const, quantity: 1, requestId: "request-12345" });
const trade = { id: "t1", symbol: "AAPL", side: "buy", quantity: 1, price: 100, currency: "USD", fxRate: 1, accountCurrency: "USD", totalCents: 10_000, realizedPnlCents: 0, cashAfterCents: 0, priceSource: "live" } as const;

describe("placeTrade", () => {
  it("passes the order to the trade function and returns its result", async () => {
    const invoker = vi.fn<TradeInvoker>(async () => ({ ok: true, trade }));
    const r = await placeTrade(db, input("u1"), invoker);
    expect(r.id).toBe("t1");
    expect(invoker).toHaveBeenCalledWith({ userId: "u1", symbol: "AAPL", side: "buy", quantity: 1, requestId: "request-12345" });
  });

  it("turns a refusal from the trade function into a TradeError", async () => {
    const invoker: TradeInvoker = async () => ({ ok: false, code: "INSUFFICIENT_FUNDS", message: "Not enough cash." });
    await expect(placeTrade(db, input("u1"), invoker)).rejects.toMatchObject({ name: "TradeError", code: "INSUFFICIENT_FUNDS" });
    await expect(placeTrade(db, input("u1"), invoker)).rejects.toBeInstanceOf(TradeError);
  });

  it("treats other failures as plain errors", async () => {
    const invoker: TradeInvoker = async () => ({ ok: false, code: "INTERNAL", message: "boom" });
    const err = await placeTrade(db, input("u1"), invoker).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(TradeError);
  });

  it("trades in-process when no trade function is configured", async () => {
    vi.stubEnv("TRADE_FUNCTION_NAME", "");
    const me = await createTestUser(db, 100_000);
    // No network here: a missing symbol is refused before any price is fetched.
    await expect(placeTrade(db, { userId: me, symbol: "", side: "buy", quantity: 1 })).rejects.toBeInstanceOf(TradeError);
  });
});
