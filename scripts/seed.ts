/**
 * Creates or updates the bootstrap admin account from environment variables.
 * Credentials are never stored in the repository. Set ADMIN_EMAIL and ADMIN_PASSWORD
 * in your environment (or .env.local for development) and run: npm run db:seed
 *
 * With --if-configured it skips quietly when the variables are not set, and reports a bad
 * password without failing. Needs TABLE_PREFIX (and DYNAMODB_ENDPOINT for DynamoDB Local).
 */
import { getDb } from "../src/db";
import { hashPassword } from "../src/lib/auth";
import { findUserIdByEmail, registerUser, normalizeEmail, updateUser } from "../src/lib/users";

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
  const existing = await findUserIdByEmail(db, normalized);
  if (existing) {
    await updateUser(db, existing, { role: "admin", passwordHash: await hashPassword(password) });
    console.log(`Updated admin: ${normalized}`);
  } else {
    const id = await registerUser(db, { email: normalized, name: "Administrator", password });
    await updateUser(db, id, { role: "admin", tier: "elite" });
    console.log(`Created admin: ${normalized}`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
