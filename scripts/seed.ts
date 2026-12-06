/**
 * Creates or updates the bootstrap admin account from environment variables.
 * Credentials are never stored in the repository. Set ADMIN_EMAIL and ADMIN_PASSWORD
 * in your environment (or .env.local for development) and run: npm run db:seed
 *
 * With --if-configured (used by the Vercel build) it skips quietly when the variables are not set,
 * and reports a bad password without failing the deploy.
 */
import { eq } from "drizzle-orm";
import { getDb } from "../src/db";
import { users } from "../src/db/schema";
import { hashPassword } from "../src/lib/auth";
import { registerUser, normalizeEmail } from "../src/lib/users";

const optional = process.argv.includes("--if-configured");

function stop(message: string): never {
  if (!optional) throw new Error(message);
  console.log(`Admin seed skipped: ${message}`);
  process.exit(0);
}

async function main() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) stop("set ADMIN_EMAIL and ADMIN_PASSWORD first.");
  if (password.length < 12) stop("ADMIN_PASSWORD must be at least 12 characters.");

  const db = await getDb();
  const normalized = normalizeEmail(email);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, normalized)).limit(1);
  if (existing) {
    await db
      .update(users)
      .set({ role: "admin", passwordHash: await hashPassword(password) })
      .where(eq(users.id, existing.id));
    console.log(`Updated admin: ${normalized}`);
  } else {
    const id = await registerUser(db, { email: normalized, name: "Administrator", password });
    await db.update(users).set({ role: "admin", tier: "elite" }).where(eq(users.id, id));
    console.log(`Created admin: ${normalized}`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
