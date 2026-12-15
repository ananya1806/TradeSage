/**
 * Creates or updates the bootstrap admin login (Cognito) from environment variables.
 * Credentials are never stored in the repository. Set ADMIN_EMAIL and ADMIN_PASSWORD
 * in your environment (or .env.local for development) and run: npm run db:seed
 *
 * With --if-configured it skips quietly when the variables are not set, and reports a bad
 * password without failing. Needs COGNITO_USER_POOL_ID and COGNITO_CLIENT_ID.
 */
import { getIdentity } from "../src/lib/identity";
import { normalizeEmail } from "../src/lib/users";

const optional = process.argv.includes("--if-configured");

function stop(message: string): never {
  if (!optional) throw new Error(message);
  console.log(`Admin seed skipped: ${message}`);
  process.exit(0);
}

/**
 * Creates (or resets) the admin login in Cognito and puts it in the `admin` group. The app
 * account and its welcome credits are created at that user's first sign-in.
 */
async function main() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) stop("set ADMIN_EMAIL and ADMIN_PASSWORD first.");
  if (password.length < 12) stop("ADMIN_PASSWORD must be at least 12 characters.");
  const normalized = normalizeEmail(email);
  await getIdentity().createConfirmedUser(normalized, password, "Administrator", true);
  console.log(`Admin ready in Cognito: ${normalized}. Log in once to open the account.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
