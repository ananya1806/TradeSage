import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { tableName, type TableKey } from "./tables";

/**
 * The app's handle on DynamoDB: a document client plus the physical name of each table.
 * Every data function takes one of these, so tests can pass a handle to DynamoDB Local.
 */
export type Db = {
  doc: DynamoDBDocumentClient;
  client: DynamoDBClient;
  prefix: string;
  t: (key: TableKey) => string;
};

export function makeDb(prefix: string, opts: { endpoint?: string; region?: string } = {}): Db {
  const client = new DynamoDBClient({
    region: opts.region ?? process.env.AWS_REGION ?? "us-east-1",
    ...(opts.endpoint ? { endpoint: opts.endpoint } : {}),
  });
  const doc = DynamoDBDocumentClient.from(client, {
    marshallOptions: { removeUndefinedValues: true, convertClassInstanceToMap: false },
  });
  return { doc, client, prefix, t: (key) => tableName(prefix, key) };
}

type Global = typeof globalThis & { __tradesageDb?: Db };
const g = globalThis as Global;

/**
 * Lazily created singleton, reused across warm Lambda invocations.
 * TABLE_PREFIX names the tables (for example `tradesage-dev`); DYNAMODB_ENDPOINT points at
 * DynamoDB Local during development and is left unset on AWS.
 */
export async function getDb(): Promise<Db> {
  if (!g.__tradesageDb) {
    const prefix = process.env.TABLE_PREFIX;
    if (!prefix) throw new Error("TABLE_PREFIX is not set");
    g.__tradesageDb = makeDb(prefix, { endpoint: process.env.DYNAMODB_ENDPOINT || undefined });
  }
  return g.__tradesageDb;
}
