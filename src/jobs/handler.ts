import type { Db } from "@/db";
import { activeAlertSymbols, evaluateAlerts } from "@/lib/alerts";
import { emailFiredAlert, type SendEmail } from "@/lib/alertEmail";
import { getQuotes } from "@/lib/market";
import type { Quote } from "@/lib/market/types";
import { emitMetric } from "@/lib/metrics";
import { reopenStuckOrders, sweepOpenOrders } from "@/lib/orders";
import { resolveDuePredictions } from "@/lib/predictions";

/**
 * Scheduled work, started by EventBridge (see the Jobs function in infra/template.yaml):
 *  - "sweep": weekdays after the US close. Fills orders whose trigger was crossed while nobody was
 *    online and resolves due predictions. Replaces the Vercel cron.
 *  - "alerts": every few minutes. Fires price alerts for every user, even when nobody is browsing,
 *    and emails the owner. Prices come through the shared quote cache, so this adds few feed calls.
 */
export type JobName = "sweep" | "alerts";
export type JobDeps = { quotes?: (symbols: string[]) => Promise<Map<string, Quote>>; send?: SendEmail };

export async function runJob(db: Db, job: string, deps: JobDeps = {}): Promise<Record<string, number>> {
  const started = Date.now();
  let result: Record<string, number>;
  if (job === "sweep") {
    const reopened = await reopenStuckOrders(db);
    result = { filled: await sweepOpenOrders(db), resolved: await resolveDuePredictions(db), reopened };
  } else if (job === "alerts") {
    const symbols = await activeAlertSymbols(db);
    if (!symbols.length) result = { symbols: 0, fired: 0 };
    else {
      const quotes = await (deps.quotes ?? getQuotes)(symbols);
      const fired = await evaluateAlerts(db, quotes, (a, price) => emailFiredAlert(db, a, price, deps.send).then(() => undefined));
      result = { symbols: symbols.length, fired };
    }
  } else {
    throw new Error(`Unknown job: ${job}`);
  }
  emitMetric("JobDurationMs", Date.now() - started, { job }, "Milliseconds");
  console.log(JSON.stringify({ job, ...result }));
  return result;
}

/** EventBridge passes the rule's input, `{"job":"sweep"}` or `{"job":"alerts"}`. */
export async function handleJobEvent(db: Db, event: unknown, deps?: JobDeps) {
  const job = typeof event === "object" && event !== null ? (event as { job?: unknown }).job : undefined;
  if (typeof job !== "string") throw new Error("Missing job name");
  return runJob(db, job, deps);
}
