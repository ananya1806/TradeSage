import { and, count, eq, gte } from "drizzle-orm";
import type { Db } from "@/db";
import { activityLog } from "@/db/schema";

export type ActivityInput = {
  userId?: string | null;
  actorId?: string | null;
  action: string;
  detail?: Record<string, unknown>;
};

/** Append-only audit trail. Works inside a transaction (pass `tx`) or on the root db. */
export async function logActivity(db: Db, input: ActivityInput): Promise<void> {
  await db.insert(activityLog).values({
    userId: input.userId ?? null,
    actorId: input.actorId ?? null,
    action: input.action,
    detail: input.detail ?? {},
  });
}

/** How many times a user performed `action` since midnight UTC (used for daily AI quotas). */
export async function countActionsToday(db: Db, userId: string, action: string): Promise<number> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const [{ n }] = await db
    .select({ n: count() })
    .from(activityLog)
    .where(and(eq(activityLog.userId, userId), eq(activityLog.action, action), gte(activityLog.createdAt, since)));
  return n;
}
