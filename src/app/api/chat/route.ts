import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { countActionsToday, logActivity } from "@/lib/activity";
import { llmChat } from "@/lib/ai";
import { llmConfigured } from "@/lib/llm";
import { getCurrentUser } from "@/lib/auth";
import { buildChatContext } from "@/lib/chatContext";
import { DISCLAIMER, SYSTEM_PROMPT } from "@/lib/chatPrompt";
import { LIMITS } from "@/lib/limits";

export const maxDuration = 45;

const body = z.object({
  message: z.string().trim().min(1).max(800),
  page: z.string().max(200).default("/"),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).max(20).default([]),
});

/** A question the assistant should refuse, caught cheaply before any model call. */
const OFF_TOPIC = /\b(recipe|girlfriend|boyfriend|dating|relationship|homework|essay|poem|lyrics|movie|workout|diet|medical|symptom|machine learning course|which course|job offer|resume|cover letter)\b/i;
const MARKET_HINT = /\b(stock|share|etf|fund|market|invest|trade|trading|buy|sell|hold|price|crypto|bitcoin|forex|gold|oil|fuel|energy|tech|hardware|semiconductor|sector|portfolio|nifty|sensex|nasdaq|s&p|dividend|earnings|ipo|bond|option|call|put|chart|indicator|rsi|macd|order|alert|screener|tradesage|p&l|profit|loss)\b/i;

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Please log in to use the assistant." }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Type a question of up to 800 characters." }, { status: 400 });
  const { message, page, history } = parsed.data;

  if (OFF_TOPIC.test(message) && !MARKET_HINT.test(message)) {
    return NextResponse.json({ reply: "I only cover markets, investing and TradeSage, so I can't help with that one. Try asking something like “Is semiconductor exposure better than energy right now?” or “How is my portfolio doing?”" });
  }

  const db = await getDb();
  if ((await countActionsToday(db, user.id, "ai.chat")) >= LIMITS.aiChatPerDay) {
    return NextResponse.json({ error: `You have reached today's limit of ${LIMITS.aiChatPerDay} assistant messages. It resets at midnight UTC.` }, { status: 429 });
  }

  const ctx = await buildChatContext(db, user.id, message, page);
  const system = `${SYSTEM_PROMPT}\n\nCONTEXT (data only)\n${ctx.text}`;
  const turns = [...history.slice(-8), { role: "user" as const, content: message }];
  const ai = await llmChat(system, turns);
  await logActivity(db, { userId: user.id, actorId: user.id, action: "ai.chat", detail: { symbols: ctx.symbols, ai: !!ai } });

  if (ai) return NextResponse.json({ reply: ai.includes("not a financial advisor") ? ai : `${ai}\n\n${DISCLAIMER}` });

  // No AI available: still answer with the data we hold.
  const snapshot = ctx.text.split("# Market snapshot")[1]?.trim();
  const brief = [...ctx.symbols.map((s) => ctx.brief.get(s)), snapshot ? `Market snapshot ${snapshot}` : null].filter(Boolean).join("\n\n");
  const note = llmConfigured() ? "The AI service is busy right now, so here is the raw data instead." : "The AI assistant is not configured on this server yet, so here is the raw data instead.";
  return NextResponse.json({ reply: `${note}\n\n${brief || "Ask about a specific stock or your portfolio and I will pull the numbers."}\n\n${DISCLAIMER}` });
}
