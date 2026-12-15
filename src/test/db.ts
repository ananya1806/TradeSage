import { inject } from "vitest";
import { makeDb, type Db } from "@/db";
import { createTables } from "@/db/tables";
import { createUserItem } from "@/lib/users";
import { createWallet } from "@/lib/wallet";
import type { InstrumentType, Quote } from "@/lib/market/types";
import type { FxFn } from "@/lib/market/fx";

/** Fresh, empty set of tables in DynamoDB Local (a unique name prefix per call). */
export async function createTestDb(): Promise<Db> {
  const prefix = `t${Math.random().toString(36).slice(2, 10)}`;
  const db = makeDb(prefix, { endpoint: inject("dynamoEndpoint"), region: "us-east-1" });
  await createTables(db.client, prefix);
  return db;
}

/** Fixed FX table: units of `to` per 1 `from`, via USD. */
const PER_USD: Record<string, number> = { USD: 1, INR: 80, EUR: 0.5, JPY: 100 };
export const fixedFx: FxFn = async (from, to) => ({ rate: PER_USD[to] / PER_USD[from], live: true });

export async function createTestUser(db: Db, cashUsdCents: number, currency = "USD"): Promise<string> {
  const id = await createUserItem(db, { id: crypto.randomUUID(), email: `u${Math.random().toString(36).slice(2)}@test.dev`, name: "Test" });
  await createWallet(db, id, cashUsdCents, currency, fixedFx);
  return id;
}

export function fixedQuote(price: number, opts: { currency?: string; type?: InstrumentType; closed?: boolean } = {}) {
  return async (symbol: string): Promise<Quote> => ({
    symbol,
    name: symbol,
    exchange: "TEST",
    type: opts.type ?? "EQUITY",
    currency: opts.currency ?? "USD",
    price,
    prevClose: price,
    change: 0,
    changePct: 0,
    open: price,
    dayHigh: price,
    dayLow: price,
    volume: 0,
    week52High: price,
    week52Low: price,
    marketState: opts.closed ? "closed" : "open",
    marketTime: Date.now(),
    asOf: Date.now(),
    source: "simulated",
  });
}
