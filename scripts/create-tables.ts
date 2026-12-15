/**
 * Creates the app's tables in DynamoDB Local for development: npm run db:tables
 * Reads DYNAMODB_ENDPOINT (for example http://localhost:8000) and TABLE_PREFIX (for example tradesage-local).
 * On AWS the tables come from infra/template.yaml instead; this script refuses to run without an endpoint.
 */
import { makeDb } from "../src/db";
import { createTables } from "../src/db/tables";

async function main() {
  const endpoint = process.env.DYNAMODB_ENDPOINT;
  const prefix = process.env.TABLE_PREFIX;
  if (!endpoint || !prefix) throw new Error("Set DYNAMODB_ENDPOINT and TABLE_PREFIX (see .env.example).");
  const db = makeDb(prefix, { endpoint });
  await createTables(db.client, prefix);
  console.log(`Tables ready in ${endpoint} with prefix ${prefix}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
