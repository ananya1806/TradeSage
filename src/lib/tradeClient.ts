import type { Db } from "@/db";
import { executeTrade, TradeError, type TradeErrorCode, type TradeInput, type TradeResult } from "./trading";
import type { TradeOutcome } from "@/trade/handler";

/**
 * How the web app places a market order. With TRADE_FUNCTION_NAME set (on AWS) the order runs in
 * the separate trade function, so trades have their own concurrency, logs and alarms. Without it
 * (local development and tests) the same code runs in-process.
 */
export type TradeInvoker = (payload: Record<string, unknown>) => Promise<TradeOutcome>;

const CODES: ReadonlySet<string> = new Set<TradeErrorCode>([
  "INVALID_SYMBOL", "INVALID_QUANTITY", "NOT_TRADABLE", "UNKNOWN_SYMBOL", "INSUFFICIENT_FUNDS", "INSUFFICIENT_SHARES",
  "POSITION_LIMIT", "NO_ACCOUNT", "STALE_ACCOUNT", "MARKET_CLOSED", "INVALID_REQUEST", "REQUEST_REUSED", "PRICE_UNAVAILABLE", "FX_UNAVAILABLE",
]);

async function invokeLambda(payload: Record<string, unknown>): Promise<TradeOutcome> {
  const { LambdaClient, InvokeCommand } = await import("@aws-sdk/client-lambda");
  const g = globalThis as typeof globalThis & { __tradesageLambda?: InstanceType<typeof LambdaClient> };
  g.__tradesageLambda ??= new LambdaClient({ region: process.env.AWS_REGION ?? "us-east-1", maxAttempts: 1 });
  const res = await g.__tradesageLambda.send(
    new InvokeCommand({ FunctionName: process.env.TRADE_FUNCTION_NAME, InvocationType: "RequestResponse", Payload: JSON.stringify(payload) }),
    { abortSignal: AbortSignal.timeout(28_000) },
  );
  if (res.FunctionError || !res.Payload) throw new Error(`trade function failed: ${res.FunctionError ?? "no response"}`);
  return JSON.parse(Buffer.from(res.Payload).toString("utf8")) as TradeOutcome;
}

/** Places the order and returns the result, or throws TradeError for a refused order. */
export async function placeTrade(db: Db, input: TradeInput, invoker?: TradeInvoker): Promise<TradeResult> {
  const useLambda = invoker ?? (process.env.TRADE_FUNCTION_NAME ? invokeLambda : null);
  if (!useLambda) return executeTrade(db, input);
  const { userId, symbol, side, quantity, requestId } = input;
  const out = await useLambda({ userId, symbol, side, quantity, ...(requestId ? { requestId } : {}) });
  if (out.ok) return out.trade;
  if (CODES.has(out.code)) throw new TradeError(out.code as TradeErrorCode, out.message);
  throw new Error(out.message);
}
