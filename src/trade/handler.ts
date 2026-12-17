import { z } from "zod";
import type { Db } from "@/db";
import { getItem } from "@/db/dynamo";
import type { UserItem } from "@/db/rows";
import { emitMetric } from "@/lib/metrics";
import { executeTrade, TradeError, type TradeErrorCode, type TradeResult } from "@/lib/trading";

/**
 * The trade function. Two kinds of caller reach it, and each proves who the user is differently:
 *
 *  1. API Gateway, `POST /v1/trade`. The route sits behind a Cognito authorizer, so by the time the
 *     event arrives the token has been checked and `requestContext.authorizer.claims.sub` is the
 *     user. The body is never trusted for the user id.
 *  2. The web function, invoking this function directly. Only the web function's IAM role may call
 *     `lambda:InvokeFunction` on it, and it passes the user id it read from the signed session
 *     cookie. An HTTP caller cannot reach this branch: API Gateway always wraps what it receives in
 *     an event with `requestContext`.
 */

const body = z.object({
  symbol: z.string().trim().min(1).max(32),
  side: z.enum(["buy", "sell"]),
  quantity: z.number().positive(),
  requestId: z.string().trim().optional(),
});
export type TradeBody = z.infer<typeof body>;

export type TradeOutcome =
  | { ok: true; trade: TradeResult }
  | { ok: false; code: TradeErrorCode | "BAD_REQUEST" | "UNAUTHORIZED" | "ACCOUNT_DISABLED" | "INTERNAL"; message: string };

type Deps = [quoteFn?: Parameters<typeof executeTrade>[2], fxFn?: Parameters<typeof executeTrade>[3]];

/** Validates the order, checks the account is usable, and trades. Never throws. */
export async function runTrade(db: Db, userId: string | undefined, raw: unknown, deps: Deps = []): Promise<TradeOutcome> {
  if (!userId) return { ok: false, code: "UNAUTHORIZED", message: "Sign in to trade." };
  const parsed = body.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, code: "BAD_REQUEST", message: parsed.error.issues[0]?.message ?? "Invalid order." };
  }
  try {
    const user = await getItem<UserItem>(db, "users", { id: userId });
    if (!user) return { ok: false, code: "NO_ACCOUNT", message: "No account found for this user." };
    if (user.disabled) return { ok: false, code: "ACCOUNT_DISABLED", message: "This account is disabled." };
    const started = Date.now();
    const trade = await executeTrade(db, { userId, ...parsed.data, requestId: parsed.data.requestId || undefined }, ...deps);
    emitMetric(trade.replayed ? "TradeReplayed" : "TradeFilled");
    emitMetric("TradeLatencyMs", Date.now() - started, {}, "Milliseconds");
    return { ok: true, trade };
  } catch (e) {
    if (e instanceof TradeError) {
      emitMetric("TradeRejected", 1, { code: e.code });
      return { ok: false, code: e.code, message: e.message };
    }
    console.error("trade failed", e);
    emitMetric("TradeFailed");
    return { ok: false, code: "INTERNAL", message: "The trade could not be completed. Nothing was changed." };
  }
}

const STATUS: Record<string, number> = {
  BAD_REQUEST: 400,
  INVALID_SYMBOL: 400,
  INVALID_QUANTITY: 400,
  INVALID_REQUEST: 400,
  UNAUTHORIZED: 401,
  ACCOUNT_DISABLED: 403,
  NO_ACCOUNT: 404,
  UNKNOWN_SYMBOL: 404,
  REQUEST_REUSED: 409,
  STALE_ACCOUNT: 409,
  NOT_TRADABLE: 422,
  MARKET_CLOSED: 422,
  INSUFFICIENT_FUNDS: 422,
  INSUFFICIENT_SHARES: 422,
  POSITION_LIMIT: 422,
  PRICE_UNAVAILABLE: 503,
  FX_UNAVAILABLE: 503,
  INTERNAL: 500,
};

export type HttpEvent = {
  body?: string | null;
  isBase64Encoded?: boolean;
  requestContext: { authorizer?: { claims?: Record<string, unknown> } | null };
};
export type DirectEvent = { userId: string } & Record<string, unknown>;

const isHttp = (e: unknown): e is HttpEvent => typeof e === "object" && e !== null && "requestContext" in e;

function parseJson(text: string | null | undefined): unknown {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/** Handles an event from either caller. Pass `deps` only in tests. */
export async function handleEvent(db: Db, event: unknown, deps: Deps = []) {
  if (isHttp(event)) {
    const claims = event.requestContext.authorizer?.claims;
    // The Cognito authorizer accepts ID tokens only; an access token has no `sub` + `token_use=id`.
    const sub = claims && claims.token_use === "id" && typeof claims.sub === "string" ? claims.sub : undefined;
    const text = event.isBase64Encoded && event.body ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
    const out = await runTrade(db, sub, parseJson(text), deps);
    return {
      statusCode: out.ok ? 200 : (STATUS[out.code] ?? 500),
      headers: { "content-type": "application/json", "cache-control": "no-store" },
      body: JSON.stringify(out),
    };
  }
  if (typeof event === "object" && event !== null && typeof (event as DirectEvent).userId === "string") {
    const { userId, ...rest } = event as DirectEvent;
    return runTrade(db, userId, rest, deps);
  }
  return { ok: false, code: "BAD_REQUEST", message: "Unrecognised request." } satisfies TradeOutcome;
}
