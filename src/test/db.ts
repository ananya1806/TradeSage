import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";
import { schema, users } from "@/db/schema";
import type { Db } from "@/db";
import { createWallet } from "@/lib/wallet";
import type { InstrumentType, Quote } from "@/lib/market/types";
import type { FxFn } from "@/lib/market/fx";

/** Fresh in-memory Postgres (PGlite) with the real migrations applied. */
export async function createTestDb(): Promise<Db> {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: path.resolve(__dirname, "../../drizzle") });
  return db as unknown as Db;
}

/** Fixed FX table: units of `to` per 1 `from`, via USD. */
const PER_USD: Record<string, number> = { USD: 1, INR: 80, EUR: 0.5, JPY: 100 };
export const fixedFx: FxFn = async (from, to) => ({ rate: PER_USD[to] / PER_USD[from], live: true });

export async function createTestUser(db: Db, cashUsdCents: number, currency = "USD"): Promise<string> {
  const [u] = await db
    .insert(users)
    .values({ email: `u${Math.random().toString(36).slice(2)}@test.dev`, name: "Test", passwordHash: "x" })
    .returning({ id: users.id });
  await createWallet(db, u.id, cashUsdCents, currency, fixedFx);
  return u.id;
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
