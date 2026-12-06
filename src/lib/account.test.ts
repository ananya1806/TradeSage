import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { accounts, cashLedger, positions, trades } from "@/db/schema";
import type { Db } from "@/db";
import { createTestDb, createTestUser, fixedFx, fixedQuote } from "@/test/db";
import { executeTrade } from "./trading";
import { getNetDepositsCents, resetAccount } from "./wallet";
import { csvCell, toCsv } from "./csv";
import { explainSignal } from "./technicals";

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

describe("resetAccount", () => {
  it("wipes trading history and restores the welcome credits", async () => {
    const userId = await createTestUser(db, 10_000_000);
    await executeTrade(db, { userId, symbol: "AAPL", side: "buy", quantity: 10 }, fixedQuote(150), fixedFx);
    await executeTrade(db, { userId, symbol: "AAPL", side: "sell", quantity: 4 }, fixedQuote(160), fixedFx);
    await resetAccount(db, userId, fixedFx);
    expect(await db.select().from(trades).where(eq(trades.userId, userId))).toHaveLength(0);
    expect(await db.select().from(positions).where(eq(positions.userId, userId))).toHaveLength(0);
    const [acct] = await db.select().from(accounts).where(eq(accounts.userId, userId));
    expect(acct.cashCents).toBe(10_000_000);
    const ledger = await db.select().from(cashLedger).where(eq(cashLedger.userId, userId));
    expect(ledger).toHaveLength(1);
    expect(ledger[0].kind).toBe("signup_grant");
    expect(await getNetDepositsCents(db, userId)).toBe(10_000_000);
  });

  it("does not touch other users", async () => {
    const a = await createTestUser(db, 10_000_000);
    const b = await createTestUser(db, 10_000_000);
    await executeTrade(db, { userId: b, symbol: "AAPL", side: "buy", quantity: 5 }, fixedQuote(100), fixedFx);
    await resetAccount(db, a, fixedFx);
    expect(await db.select().from(trades).where(eq(trades.userId, b))).toHaveLength(1);
  });
});

describe("CSV export", () => {
  it("quotes cells and neutralises spreadsheet formulas", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell(null)).toBe("");
    expect(toCsv(["x", "y"], [[1, "two"]])).toBe("﻿x,y\r\n1,two\r\n");
  });
});

describe("signal explanations", () => {
  it("explains moving averages and oscillators against the price", () => {
    const ma = explainSignal({ name: "EMA 50", value: 100, vote: "sell" }, 90);
    expect(ma.why).toContain("below");
    const rsi = explainSignal({ name: "RSI (14)", value: 25, vote: "buy" }, 90);
    expect(rsi.why).toContain("below 30");
    expect(explainSignal({ name: "ADX (14)", value: 12, vote: "neutral" }, 1).why).toContain("no clear trend");
  });
});
