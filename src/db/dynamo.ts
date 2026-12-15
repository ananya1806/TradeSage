import {
  BatchGetCommand,
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
  type QueryCommandInput,
  type ScanCommandInput,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
import type { Db } from "./index";
import type { TableKey } from "./tables";

type Item = Record<string, unknown>;
export type TransactItem = NonNullable<TransactWriteCommandInput["TransactItems"]>[number];

export const newId = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();
/** Sort key that orders items by time and stays unique within the same millisecond. */
export const timeKey = (iso: string, id: string) => `${iso}#${id}`;

const DATE_KEYS = ["createdAt", "lastLoginAt", "openedAt", "closedAt", "triggeredAt", "resolveAt", "updatedAt"] as const;
const INTERNAL_KEYS = ["sk", "openSymbol", "activeSymbol", "pending", "feed", "owner", "expiresAt", "version", "positionCount", "tradeCount", "currencyEpoch", "pendingCurrency"];

/** Turns a stored item into the row shape the app uses: ISO strings become Dates, index-only attributes are dropped. */
export function row<T>(item: Item): T {
  const out: Item = { ...item };
  for (const k of INTERNAL_KEYS) delete out[k];
  for (const k of DATE_KEYS) {
    if (typeof out[k] === "string") out[k] = new Date(out[k] as string);
  }
  return out as T;
}

export async function getItem<T = Item>(db: Db, table: TableKey, key: Item, consistent = false): Promise<T | null> {
  const r = await db.doc.send(new GetCommand({ TableName: db.t(table), Key: key, ConsistentRead: consistent }));
  return (r.Item as T | undefined) ?? null;
}

export async function putItem(db: Db, table: TableKey, item: Item, condition?: string): Promise<void> {
  await db.doc.send(new PutCommand({ TableName: db.t(table), Item: item, ...(condition ? { ConditionExpression: condition } : {}) }));
}

export async function deleteItem(db: Db, table: TableKey, key: Item): Promise<void> {
  await db.doc.send(new DeleteCommand({ TableName: db.t(table), Key: key }));
}

type UpdateOpts = { set?: Item; remove?: string[]; condition?: string; values?: Item; names?: Record<string, string> };

/** Builds `SET a = :a, ... REMOVE b` with placeholder names, plus an optional condition. */
export function updateParts(opts: UpdateOpts) {
  const names: Record<string, string> = { ...(opts.names ?? {}) };
  const values: Item = { ...(opts.values ?? {}) };
  const sets = Object.entries(opts.set ?? {}).map(([k, v], i) => {
    names[`#s${i}`] = k;
    values[`:s${i}`] = v;
    return `#s${i} = :s${i}`;
  });
  const removes = (opts.remove ?? []).map((k, i) => {
    names[`#r${i}`] = k;
    return `#r${i}`;
  });
  const expr = [sets.length ? `SET ${sets.join(", ")}` : "", removes.length ? `REMOVE ${removes.join(", ")}` : ""].filter(Boolean).join(" ");
  return {
    UpdateExpression: expr,
    ExpressionAttributeNames: Object.keys(names).length ? names : undefined,
    ExpressionAttributeValues: Object.keys(values).length ? values : undefined,
    ...(opts.condition ? { ConditionExpression: opts.condition } : {}),
  };
}

/** Conditional update. Returns false when the condition did not hold (nothing changed). */
export async function updateItem(db: Db, table: TableKey, key: Item, opts: UpdateOpts): Promise<boolean> {
  try {
    await db.doc.send(new UpdateCommand({ TableName: db.t(table), Key: key, ...updateParts(opts) }));
    return true;
  } catch (e) {
    if (opts.condition && isConditionFailure(e)) return false;
    throw e;
  }
}

export function updateTx(db: Db, table: TableKey, key: Item, opts: UpdateOpts): TransactItem {
  return { Update: { TableName: db.t(table), Key: key, ...updateParts(opts) } as NonNullable<TransactItem["Update"]> };
}

export function putTx(db: Db, table: TableKey, item: Item, condition?: string): TransactItem {
  return { Put: { TableName: db.t(table), Item: item, ...(condition ? { ConditionExpression: condition } : {}) } };
}

export function deleteTx(db: Db, table: TableKey, key: Item): TransactItem {
  return { Delete: { TableName: db.t(table), Key: key } };
}

/** All-or-nothing write of up to 100 items. */
export async function transact(db: Db, items: TransactItem[]): Promise<void> {
  await db.doc.send(new TransactWriteCommand({ TransactItems: items }));
}

/** True when a write failed only because its condition no longer held (another write got there first). */
export function isConditionFailure(e: unknown): boolean {
  const err = e as { name?: string; CancellationReasons?: { Code?: string }[] };
  if (err?.name === "ConditionalCheckFailedException") return true;
  if (err?.name === "TransactionCanceledException") {
    return (err.CancellationReasons ?? []).some((r) => r.Code === "ConditionalCheckFailed" || r.Code === "TransactionConflict");
  }
  return err?.name === "TransactionConflictException";
}

export class ConflictError extends Error {
  constructor() {
    super("Too many changes at once. Please try again.");
    this.name = "ConflictError";
  }
}

/**
 * Optimistic concurrency: `attempt` reads the current state and writes it back with a condition
 * (usually the account version). When another write won the race, it runs again on fresh data.
 */
export async function withRetry<T>(attempt: () => Promise<T>, tries = 40): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await attempt();
    } catch (e) {
      if (!isConditionFailure(e) || i >= tries - 1) throw isConditionFailure(e) ? new ConflictError() : e;
      await new Promise((r) => setTimeout(r, 2 + Math.random() * Math.min(50, 4 * (i + 1))));
    }
  }
}

type QueryOpts = Omit<QueryCommandInput, "TableName" | "KeyConditionExpression" | "ExpressionAttributeValues"> & {
  values?: Item;
  /** Stop after this many items (across pages). */
  max?: number;
};

/** Query every page (or until `max`). */
export async function queryAll<T = Item>(db: Db, table: TableKey, keyCondition: string, opts: QueryOpts = {}): Promise<T[]> {
  const { values, max, ...rest } = opts;
  const out: T[] = [];
  let start: Item | undefined;
  do {
    const r = await db.doc.send(
      new QueryCommand({
        ...rest,
        TableName: db.t(table),
        KeyConditionExpression: keyCondition,
        ExpressionAttributeValues: values,
        ExclusiveStartKey: start,
        ...(max && !rest.FilterExpression ? { Limit: Math.min(1000, max - out.length) } : {}),
      }),
    );
    out.push(...((r.Items ?? []) as T[]));
    start = r.LastEvaluatedKey;
  } while (start && (!max || out.length < max));
  return max ? out.slice(0, max) : out;
}

/** Items for one partition key, e.g. everything a user owns in a table. */
export function queryByPk<T = Item>(db: Db, table: TableKey, pkName: string, pkValue: string, opts: QueryOpts = {}): Promise<T[]> {
  return queryAll<T>(db, table, "#pk = :pk", {
    ...opts,
    ExpressionAttributeNames: { ...(opts.ExpressionAttributeNames ?? {}), "#pk": pkName },
    values: { ...(opts.values ?? {}), ":pk": pkValue },
  });
}

/** Count of items matching a key condition (and optional filter), without fetching them. */
export async function countQuery(db: Db, table: TableKey, keyCondition: string, opts: Omit<QueryOpts, "max"> = {}): Promise<number> {
  const { values, ...rest } = opts;
  let n = 0;
  let start: Item | undefined;
  do {
    const r = await db.doc.send(
      new QueryCommand({ ...rest, TableName: db.t(table), KeyConditionExpression: keyCondition, ExpressionAttributeValues: values, Select: "COUNT", ExclusiveStartKey: start }),
    );
    n += r.Count ?? 0;
    start = r.LastEvaluatedKey;
  } while (start);
  return n;
}

/** Full table (or index) scan. Used only for admin views, leaderboards and the daily sweep. */
export async function scanAll<T = Item>(db: Db, table: TableKey, opts: Omit<ScanCommandInput, "TableName"> & { max?: number } = {}): Promise<T[]> {
  const { max, ...rest } = opts;
  const out: T[] = [];
  let start: Item | undefined;
  do {
    const r = await db.doc.send(new ScanCommand({ ...rest, TableName: db.t(table), ExclusiveStartKey: start }));
    out.push(...((r.Items ?? []) as T[]));
    start = r.LastEvaluatedKey;
  } while (start && (!max || out.length < max));
  return max ? out.slice(0, max) : out;
}

export async function countScan(db: Db, table: TableKey, opts: Omit<ScanCommandInput, "TableName" | "Select"> = {}): Promise<number> {
  let n = 0;
  let start: Item | undefined;
  do {
    const r = await db.doc.send(new ScanCommand({ ...opts, TableName: db.t(table), Select: "COUNT", ExclusiveStartKey: start }));
    n += r.Count ?? 0;
    start = r.LastEvaluatedKey;
  } while (start);
  return n;
}

export async function batchGet<T = Item>(db: Db, table: TableKey, keys: Item[]): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    let pending: Item[] | undefined = keys.slice(i, i + 100);
    for (let tries = 0; pending?.length && tries < 8; tries++) {
      const r = await db.doc.send(new BatchGetCommand({ RequestItems: { [db.t(table)]: { Keys: pending } } }));
      out.push(...((r.Responses?.[db.t(table)] ?? []) as T[]));
      pending = r.UnprocessedKeys?.[db.t(table)]?.Keys as Item[] | undefined;
    }
  }
  return out;
}

export async function batchDelete(db: Db, table: TableKey, keys: Item[]): Promise<void> {
  for (let i = 0; i < keys.length; i += 25) {
    let requests = keys.slice(i, i + 25).map((Key) => ({ DeleteRequest: { Key } }));
    for (let tries = 0; requests.length && tries < 8; tries++) {
      const r = await db.doc.send(new BatchWriteCommand({ RequestItems: { [db.t(table)]: requests } }));
      requests = (r.UnprocessedItems?.[db.t(table)] ?? []) as typeof requests;
      if (requests.length) await new Promise((res) => setTimeout(res, 50 * (tries + 1)));
    }
  }
}

/** Deletes every item in one partition (for example all of a user's trades). */
export async function deletePartition(db: Db, table: TableKey, pkName: string, pkValue: string, skName?: string): Promise<number> {
  const items = await queryByPk<Item>(db, table, pkName, pkValue, {
    ProjectionExpression: skName ? "#pk, #sk" : "#pk",
    ExpressionAttributeNames: skName ? { "#sk": skName } : {},
  });
  await batchDelete(
    db,
    table,
    items.map((it) => (skName ? { [pkName]: it[pkName], [skName]: it[skName] } : { [pkName]: it[pkName] })),
  );
  return items.length;
}
