import type { PgDatabase } from "drizzle-orm/pg-core";
import { schema } from "./schema";

/**
 * Any Drizzle Postgres database. The same queries run against a hosted Postgres
 * (node-postgres) in production and an embedded PGlite database in local dev and tests.
 */
export type Db = PgDatabase<any, typeof schema, any>;

type Global = typeof globalThis & { __tradesageDb?: Promise<Db> };
const g = globalThis as Global;

async function connect(url: string): Promise<Db> {
  if (url.startsWith("pglite:")) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    // pglite://./.data/dev  ->  ./.data/dev (on-disk embedded database directory)
    const client = new PGlite(url.replace(/^pglite:\/\//, ""));
    return drizzle({ client, schema }) as unknown as Db;
  }
  const { default: pg } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const pool = new pg.Pool({
    connectionString: url,
    max: 5,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 5_000,
    ssl: url.includes("localhost") ? false : { rejectUnauthorized: true },
  });
  return drizzle({ client: pool, schema }) as unknown as Db;
}

/** Lazily created singleton so hot reloads and serverless warm starts reuse one connection pool. */
export function getDb(): Promise<Db> {
  if (!g.__tradesageDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    g.__tradesageDb = connect(url);
  }
  return g.__tradesageDb;
}
