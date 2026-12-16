/**
 * Load test for the trade route. Proves two things against the deployed stack:
 *   1. No overspend: accounts that cannot afford all their orders never go below zero, and every
 *      account reconciles (cash = sum of ledger, trades = ledger buys = position).
 *   2. Speed: latency percentiles and throughput of POST /v1/trade.
 * Every order is sent twice with the same request id, so it also proves duplicates trade once.
 *
 * It creates throwaway users in the real Cognito pool and tables, then deletes them (unless --keep).
 * Run it only against dev, after the Lambda concurrency limit has been raised.
 *
 *   AWS_PROFILE=<your profile> AWS_REGION=us-east-1 TABLE_PREFIX=tradesage-dev \
 *   COGNITO_USER_POOL_ID=<pool> COGNITO_CLIENT_ID=<client> \
 *   npx tsx scripts/load-test.ts --url https://<site>/v1/trade [--users 20] [--fills 5] [--concurrency 50] [--symbol BTC-USD] [--qty 0.001] [--keep]
 *
 * The pool and client ids are outputs of the tradesage-auth-dev stack; the url is the TradeUrl output
 * of the tradesage-dev stack. Needs permission to administer the pool and to use the tables.
 */
import { randomBytes } from "node:crypto";
import { getDb } from "../src/db";
import { getIdentity } from "../src/lib/identity";
import { getQuote } from "../src/lib/market";
import { createUserItem, deleteUser } from "../src/lib/users";
import { createWallet } from "../src/lib/wallet";
import { reconcileUser, summarize } from "../src/trade/loadtest";

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const num = (name: string, fallback: number) => {
  const n = Number(arg(name, String(fallback)));
  if (!Number.isFinite(n) || n <= 0) throw new Error(`--${name} must be a positive number`);
  return n;
};

type Sent = { userIdx: number; status: number; ms: number; tradeId?: string; replayed?: boolean; code?: string };

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

async function main() {
  const url = arg("url");
  if (!url?.startsWith("https://")) throw new Error("Pass --url https://<site>/v1/trade (the TradeUrl output of the stack).");
  if (!process.env.TABLE_PREFIX?.includes("dev")) throw new Error("TABLE_PREFIX must be a dev stack (for example tradesage-dev). Refusing to run.");
  const users = num("users", 20), fills = num("fills", 5), concurrency = num("concurrency", 50);
  const symbol = (arg("symbol", "BTC-USD") as string).toUpperCase(), qty = num("qty", 0.001);
  const keep = process.argv.includes("--keep");
  const attempts = fills * 3; // each user tries three times as many orders as they can afford

  const db = await getDb(), idp = getIdentity();
  const quote = await getQuote(symbol);
  if (quote.source !== "live" || quote.currency !== "USD") throw new Error(`Need a live USD price for ${symbol}; got ${quote.source} ${quote.currency}.`);
  const startCents = Math.round(quote.price * qty * (fills + 0.5) * 100);
  console.log(`Price ${quote.price} ${symbol}; each user gets ${(startCents / 100).toFixed(2)} USD, enough for about ${fills} of ${attempts} orders.`);

  const run = randomBytes(4).toString("hex");
  const password = `${randomBytes(12).toString("base64url")}aA1!`;
  const people: { id: string; email: string; token: string }[] = [];
  try {
    console.log(`Creating ${users} test users...`);
    await pool(Array.from({ length: users }, (_, i) => i), 5, async (i) => {
      const email = `loadtest-${run}-${i}@example.com`;
      const id = await idp.createConfirmedUser(email, password, `Load test ${i}`, false);
      await createUserItem(db, { id, email, name: `Load test ${i}` });
      await createWallet(db, id, startCents, "USD");
      const { idToken } = await idp.signIn(email, password);
      people.push({ id, email, token: idToken });
    });
    if (people.length !== users) throw new Error(`Only ${people.length} of ${users} test users were created.`);

    const jobs = people.flatMap((_, userIdx) =>
      Array.from({ length: attempts }, (_, n) => ({ userIdx, requestId: `lt-${run}-${userIdx}-${n}` })).flatMap((j) => [j, j]),
    );
    // Shuffle so the duplicates and users are interleaved instead of arriving in neat pairs.
    for (let i = jobs.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [jobs[i], jobs[k]] = [jobs[k], jobs[i]]; }

    console.log(`Sending ${jobs.length} requests (${concurrency} at a time)...`);
    const sent: Sent[] = [];
    const t0 = Date.now();
    await pool(jobs, concurrency, async (j) => {
      const started = Date.now();
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: people[j.userIdx].token },
          body: JSON.stringify({ symbol, side: "buy", quantity: qty, requestId: j.requestId }),
        });
        const text = await res.text();
        let body: { ok?: boolean; code?: string; trade?: { id: string; replayed?: boolean } } = {};
        try { body = JSON.parse(text); } catch { /* gateway errors are not JSON */ }
        sent.push({ userIdx: j.userIdx, status: res.status, ms: Date.now() - started, tradeId: body.trade?.id, replayed: body.trade?.replayed, code: body.code });
      } catch {
        sent.push({ userIdx: j.userIdx, status: 0, ms: Date.now() - started });
      }
    });
    const elapsed = Date.now() - t0;

    const byStatus: Record<string, number> = {};
    for (const s of sent) byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
    const byCode: Record<string, number> = {};
    for (const s of sent) if (s.code) byCode[s.code] = (byCode[s.code] ?? 0) + 1;
    const serverFailures = sent.filter((s) => s.status === 0 || s.status >= 500 || s.status === 429).length;

    console.log("Reading every account back from the database...");
    const checks = [];
    for (let i = 0; i < people.length; i++) {
      const ids = new Set(sent.filter((s) => s.userIdx === i && s.status === 200 && s.tradeId).map((s) => s.tradeId as string));
      checks.push(await reconcileUser(db, people[i].id, startCents, ids));
    }
    const problems = checks.flatMap((c) => c.problems.map((p) => `${c.userId}: ${p}`));
    const filled = checks.reduce((t, c) => t + c.filledTrades, 0);
    const lowest = Math.min(...checks.map((c) => c.cashCents));

    const lat = summarize(sent.map((s) => s.ms), elapsed);
    console.log("\n=== Result ===");
    console.log(`Requests: ${lat.requests} in ${(elapsed / 1000).toFixed(1)} s (${lat.perSecond}/s)`);
    console.log(`Status codes: ${JSON.stringify(byStatus)}`);
    console.log(`Refusals by code: ${JSON.stringify(byCode)}`);
    console.log(`Latency ms: p50 ${lat.p50}, p95 ${lat.p95}, p99 ${lat.p99}, max ${lat.max}`);
    console.log(`Trades filled: ${filled} (at most ${users * (fills + 1)} possible); lowest cash left: ${lowest} cents`);
    console.log(`Server errors, throttles or timeouts: ${serverFailures}`);
    console.log(`Overspend and reconciliation problems: ${problems.length}`);
    for (const p of problems.slice(0, 20)) console.log(`  - ${p}`);
    const pass = problems.length === 0 && lowest >= 0 && filled > 0 && serverFailures === 0;
    console.log(pass ? "\nPASS: no overspend, every duplicate traded once, no server errors." : "\nFAIL: see above.");
    process.exitCode = pass ? 0 : 1;
  } finally {
    if (keep) console.log("Keeping the test users (--keep).");
    else {
      console.log("Deleting test users...");
      await pool(people, 5, async (p) => deleteUser(db, p.id, p.id, idp).catch((e) => console.error(`could not delete ${p.email}:`, e instanceof Error ? e.message : e)));
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
