import type { Db } from "@/db";
import { countQuery, newId, nowIso, putItem, putTx, timeKey, type TransactItem } from "@/db/dynamo";

export type ActivityInput = {
  userId?: string | null;
  actorId?: string | null;
  action: string;
  detail?: Record<string, unknown>;
};

function activityItem(input: ActivityInput) {
  const id = newId();
  const createdAt = nowIso();
  const sk = timeKey(createdAt, id);
  return {
    owner: input.userId ?? "none",
    sk,
    feed: "all",
    id,
    userId: input.userId ?? null,
    actorId: input.actorId ?? null,
    action: input.action,
    detail: input.detail ?? {},
    createdAt,
  };
}

/** Append-only audit trail. */
export async function logActivity(db: Db, input: ActivityInput): Promise<void> {
  await putItem(db, "activity", activityItem(input));
}

/** The same audit entry as part of a transaction, so it is written only if the change is. */
export function activityTx(db: Db, input: ActivityInput): TransactItem {
  return putTx(db, "activity", activityItem(input));
}

/** How many times a user performed `action` since midnight UTC (used for daily AI quotas). */
export async function countActionsToday(db: Db, userId: string, action: string): Promise<number> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  return countQuery(db, "activity", "#o = :o AND #sk >= :since", {
    FilterExpression: "#a = :a",
    ExpressionAttributeNames: { "#o": "owner", "#sk": "sk", "#a": "action" },
    values: { ":o": userId, ":since": since.toISOString(), ":a": action },
  });
}
