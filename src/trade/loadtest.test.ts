import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { updateItem } from "@/db/dynamo";
import { createTestDb, createTestUser, fixedFx, fixedQuote } from "@/test/db";
import { executeTrade } from "@/lib/trading";
import { percentile, reconcileUser, summarize } from "./loadtest";

describe("summarize", () => {
  it("computes percentiles and throughput", () => {
    const s = summarize(Array.from({ length: 100 }, (_, i) => i + 1), 2000);
    expect(s).toMatchObject({ requests: 100, p50: 50, p95: 95, p99: 99, max: 100, perSecond: 50 });
  });
  it("handles no data", () => {
    expect(percentile([], 95)).toBe(0);
    expect(summarize([], 0)).toMatchObject({ requests: 0, max: 0, perSecond: 0 });
  });
});

describe("reconcileUser", () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  });
  const buy = (userId: string, requestId: string) => executeTrade(db, { userId, symbol: "AAPL", side: "buy", quantity: 1, requestId }, fixedQuote(100), fixedFx);

  it("passes for a normal run, even with parallel orders that cannot all fill", async () => {
    const userId = await createTestUser(db, 50_000);
    const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => buy(userId, `order-${i}-abcdefgh`)));
    const ids = new Set(results.flatMap((r) => (r.status === "fulfilled" ? [r.value.id] : [])));
    const check = await reconcileUser(db, userId, 50_000, ids);
    expect(check.problems).toEqual([]);
    expect(check.filledTrades).toBe(ids.size);
    expect(check.filledTrades).toBeLessThanOrEqual(5);
  });

  it("flags an account that was overspent", async () => {
    const userId = await createTestUser(db, 50_000);
    const r = await buy(userId, "order-1-abcdefgh");
    await updateItem(db, "users", { id: userId }, { set: { cashCents: -1 } });
    const check = await reconcileUser(db, userId, 50_000, new Set([r.id]));
    expect(check.problems.join(" ")).toMatch(/overspent/);
  });

  it("flags a trade the API reported but the database does not hold", async () => {
    const userId = await createTestUser(db, 50_000);
    const r = await buy(userId, "order-1-abcdefgh");
    const check = await reconcileUser(db, userId, 50_000, new Set([r.id, "ghost-trade"]));
    expect(check.problems.join(" ")).toMatch(/ghost-trade/);
  });
});
