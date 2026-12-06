"use server";

import { revalidatePath } from "next/cache";
import { and, count, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { customIndicators } from "@/db/schema";
import { countActionsToday, logActivity } from "@/lib/activity";
import { draftIndicator } from "@/lib/aiDraft";
import { getCurrentUser } from "@/lib/auth";
import { validateFormula } from "@/lib/formula";
import { LIMITS } from "@/lib/limits";
import type { FormState } from "./types";

const schema = z.object({
  name: z.string().trim().min(1, "Give it a name.").max(40),
  formula: z.string().max(2000),
  placement: z.enum(["overlay", "pane"]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour."),
});

export async function saveCustomIndicatorAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  const err = validateFormula(parsed.data.formula);
  if (err) return { error: err };
  const db = await getDb();
  const [{ n }] = await db.select({ n: count() }).from(customIndicators).where(eq(customIndicators.userId, user.id));
  if (n >= LIMITS.maxCustomIndicators) return { error: `You can save up to ${LIMITS.maxCustomIndicators} custom indicators.` };
  await db.insert(customIndicators).values({ userId: user.id, ...parsed.data });
  revalidatePath("/", "layout");
  return { ok: `Saved "${parsed.data.name}". Turn it on from the list.` };
}

export async function deleteCustomIndicatorAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!user || !id.success) return;
  await (await getDb()).delete(customIndicators).where(and(eq(customIndicators.id, id.data), eq(customIndicators.userId, user.id)));
  revalidatePath("/", "layout");
}

export type DraftState = { error?: string; draft?: import("@/lib/aiDraft").IndicatorDraft } | null;

const AI_DRAFTS_PER_DAY = LIMITS.aiDraftsPerDay;

export async function draftIndicatorAction(_: DraftState, formData: FormData): Promise<DraftState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please log in again." };
  const description = z.string().trim().min(8, "Describe the indicator in a sentence or two.").max(1200).safeParse(formData.get("description"));
  if (!description.success) return { error: description.error.issues[0]?.message };
  const db = await getDb();
  if ((await countActionsToday(db, user.id, "ai.indicator_draft")) >= AI_DRAFTS_PER_DAY) return { error: `You can draft ${AI_DRAFTS_PER_DAY} indicators with AI per day.` };
  const result = await draftIndicator(description.data);
  if ("error" in result) return { error: result.error };
  await logActivity(db, { userId: user.id, actorId: user.id, action: "ai.indicator_draft", detail: { name: result.name } });
  return { draft: result };
}
