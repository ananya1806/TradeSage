import { CreateTableCommand, DescribeTableCommand, UpdateTimeToLiveCommand, type DynamoDBClient } from "@aws-sdk/client-dynamodb";

/**
 * Every DynamoDB table the app uses. The same definitions create the tables in DynamoDB Local
 * (tests and local development); infra/template.yaml declares the identical tables on AWS, and
 * src/db/tables.test.ts checks that the two stay in step.
 *
 * Physical name: `<prefix>-<name>`, for example `tradesage-dev-positions`.
 */
type Key = { name: string; type: "S" | "N" };
export type IndexDef = { name: string; pk: Key; sk?: Key };
export type TableDef = { name: string; pk: Key; sk?: Key; indexes?: IndexDef[]; ttl?: string };

const S = (name: string): Key => ({ name, type: "S" });
const N = (name: string): Key => ({ name, type: "N" });

export const TABLES = {
  /** One item per user: profile, password hash (until Cognito) and wallet (cash, currency, version). */
  users: { name: "users", pk: S("id") },
  /** Enforces unique email addresses and finds a user by email. */
  emails: { name: "emails", pk: S("email") },
  positions: { name: "positions", pk: S("userId"), sk: S("symbol") },
  /** Sort key `<ISO time>#<id>`, so a user's trades come back in time order. */
  trades: { name: "trades", pk: S("userId"), sk: S("sk") },
  ledger: { name: "ledger", pk: S("userId"), sk: S("sk") },
  /** `openSymbol` is set only while an order is open, so the index holds open orders only. */
  orders: { name: "orders", pk: S("userId"), sk: S("id"), indexes: [{ name: "open-by-symbol", pk: S("openSymbol"), sk: S("createdAt") }] },
  /** `activeSymbol` is set only while an alert is active. */
  alerts: { name: "alerts", pk: S("userId"), sk: S("id"), indexes: [{ name: "active-by-symbol", pk: S("activeSymbol"), sk: S("createdAt") }] },
  watchlist: { name: "watchlist", pk: S("userId"), sk: S("symbol") },
  indicators: { name: "indicators", pk: S("userId"), sk: S("id") },
  /** `pending` is set only until a prediction is resolved. */
  predictions: { name: "predictions", pk: S("userId"), sk: S("id"), indexes: [{ name: "pending-by-due", pk: S("pending"), sk: S("resolveAt") }] },
  scenarios: { name: "scenarios", pk: S("userId"), sk: S("id"), indexes: [{ name: "by-scenario", pk: S("scenario"), sk: N("returnPct") }] },
  /** Audit trail per user (`owner` = user id, or "none"); the `feed` index lists everything newest first. */
  activity: { name: "activity", pk: S("owner"), sk: S("sk"), indexes: [{ name: "feed", pk: S("feed"), sk: S("sk") }] },
  settings: { name: "settings", pk: S("key") },
  /** Failed-login log for rate limiting; items expire on their own (TTL). */
  loginAttempts: { name: "login-attempts", pk: S("key"), sk: S("sk"), ttl: "expiresAt" },
  /**
   * One item per (user, request id) for trades, written in the same transaction as the trade
   * itself, so a repeated request returns the first result instead of trading again. Expires
   * after a day (TTL). The key is `<userId>#<requestId>`.
   */
  idempotency: { name: "idempotency", pk: S("requestKey"), ttl: "expiresAt" },
  /**
   * Latest real quote per symbol, shared by every Lambda instance so the price feed is called far
   * less often. Freshness is decided in code from `fetchedAt`; `expiresAt` (TTL) only cleans up.
   */
  quoteCache: { name: "quote-cache", pk: S("symbol"), ttl: "expiresAt" },
} as const satisfies Record<string, TableDef>;

export type TableKey = keyof typeof TABLES;

export const tableName = (prefix: string, key: TableKey) => `${prefix}-${TABLES[key].name}`;

/** Creates any missing tables (pay per request). Used against DynamoDB Local only. */
export async function createTables(client: DynamoDBClient, prefix: string): Promise<void> {
  await Promise.all(
    (Object.keys(TABLES) as TableKey[]).map(async (key) => {
      const def: TableDef = TABLES[key];
      const TableName = tableName(prefix, key);
      try {
        await client.send(new DescribeTableCommand({ TableName }));
        return;
      } catch (e) {
        if ((e as Error).name !== "ResourceNotFoundException") throw e;
      }
      const keys = [def.pk, def.sk, ...(def.indexes ?? []).flatMap((i) => [i.pk, i.sk])].filter((k): k is Key => !!k);
      const attrs = [...new Map(keys.map((k) => [k.name, k])).values()];
      await client.send(
        new CreateTableCommand({
          TableName,
          BillingMode: "PAY_PER_REQUEST",
          AttributeDefinitions: attrs.map((k) => ({ AttributeName: k.name, AttributeType: k.type })),
          KeySchema: [{ AttributeName: def.pk.name, KeyType: "HASH" }, ...(def.sk ? [{ AttributeName: def.sk.name, KeyType: "RANGE" as const }] : [])],
          GlobalSecondaryIndexes: def.indexes?.map((i) => ({
            IndexName: i.name,
            KeySchema: [{ AttributeName: i.pk.name, KeyType: "HASH" as const }, ...(i.sk ? [{ AttributeName: i.sk.name, KeyType: "RANGE" as const }] : [])],
            Projection: { ProjectionType: "ALL" as const },
          })),
        }),
      );
      if (def.ttl) {
        await client.send(new UpdateTimeToLiveCommand({ TableName, TimeToLiveSpecification: { AttributeName: def.ttl, Enabled: true } }));
      }
    }),
  );
}
