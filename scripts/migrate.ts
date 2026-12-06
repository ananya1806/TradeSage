/**
 * Applies pending SQL migrations from ./drizzle to DATABASE_URL.
 * Run with: npm run db:migrate
 */
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { getDb } from "../src/db";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const db = await getDb();
  if (url.startsWith("pglite:")) {
    await migratePglite(db as never, { migrationsFolder: "./drizzle" });
  } else {
    await migratePg(db as never, { migrationsFolder: "./drizzle" });
  }
  console.log("Migrations applied.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
