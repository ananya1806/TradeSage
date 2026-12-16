/**
 * Security checks against a deployed stack. Run it against dev:
 *
 *   npx tsx scripts/security-check.ts --site https://<id>.cloudfront.net [--bucket <StaticBucketName>] [--burst]
 *
 * Without credentials it runs the public checks (headers, protected routes, bad tokens, S3 access).
 * With TABLE_PREFIX (a dev stack), COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID and AWS credentials it also
 * creates two throwaway users and proves one user's token can only ever trade on that user's own
 * account, then deletes them. `--burst` also fires 300 quick requests to confirm throttling.
 * Exit code 1 if any check fails.
 */
import { randomBytes } from "node:crypto";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const results: { name: string; ok: boolean; detail: string }[] = [];
function check(name: string, ok: boolean, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const get = (url: string, init: RequestInit = {}) => fetch(url, { redirect: "manual", ...init });

async function publicChecks(site: string, bucket?: string, burst = false) {
  const home = await get(site);
  for (const [h, want] of [
    ["x-frame-options", "DENY"],
    ["x-content-type-options", "nosniff"],
    ["referrer-policy", "strict-origin-when-cross-origin"],
    ["strict-transport-security", "max-age="],
    ["permissions-policy", "camera=()"],
  ] as const) {
    const v = home.headers.get(h);
    check(`header ${h}`, !!v && v.includes(want), v ?? "missing");
  }
  check("no x-powered-by header", !home.headers.get("x-powered-by"));
  const plain = (await get(site.replace("https://", "http://"))).status;
  check("http is redirected to https", [301, 302, 307, 308].includes(plain), String(plain));

  check("health endpoint answers", (await get(`${site}/api/health`)).status === 200);

  for (const path of ["/dashboard", "/portfolio", "/orders", "/settings", "/admin", "/admin/users/00000000-0000-4000-8000-000000000000"]) {
    const r = await get(`${site}${path}`);
    check(`signed-out ${path} goes to login`, [302, 303, 307, 308].includes(r.status) && (r.headers.get("location") ?? "").includes("/login"), `${r.status} ${r.headers.get("location") ?? ""}`);
  }
  const forged = await get(`${site}/dashboard`, { headers: { cookie: "ts_session=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhZG1pbiJ9.forged" } });
  check("a forged session cookie is not accepted", [302, 303, 307, 308].includes(forged.status) && (forged.headers.get("location") ?? "").includes("/login"), String(forged.status));
  const none = await get(`${site}/dashboard`, { headers: { cookie: "ts_session=" + "A".repeat(64) } });
  check("a junk session cookie is not accepted", [302, 303, 307, 308].includes(none.status));

  check("export trades needs login", (await get(`${site}/api/export/trades`)).status === 401);
  check("export ledger needs login", (await get(`${site}/api/export/ledger`)).status === 401);
  const chat = await get(`${site}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "hello" }) });
  check("chat needs login", chat.status === 401);
  check("old cron route refuses callers without the secret", (await get(`${site}/api/cron/sweep`)).status === 401);
  check("old cron route refuses a guessed secret", (await get(`${site}/api/cron/sweep`, { headers: { authorization: "Bearer guess" } })).status === 401);

  const trade = `${site}/v1/trade`;
  const body = JSON.stringify({ symbol: "BTC-USD", side: "buy", quantity: 0.0001, requestId: `sec-${randomBytes(6).toString("hex")}` });
  const headers = { "content-type": "application/json" };
  check("trade route without a token is refused", [401, 403].includes((await get(trade, { method: "POST", headers, body })).status));
  check("trade route with a junk token is refused", [401, 403].includes((await get(trade, { method: "POST", headers: { ...headers, authorization: "junk" }, body })).status));
  const unsigned = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from('{"sub":"x","token_use":"id"}').toString("base64url")}.`;
  check("trade route with an unsigned (alg none) token is refused", [401, 403].includes((await get(trade, { method: "POST", headers: { ...headers, authorization: unsigned }, body })).status));
  check("trade route is not open to GET", [403, 404, 405].includes((await get(trade)).status));

  const err = await get(`${site}/api/candles?s=%00%27%22%3C%2F&tf=zzz`);
  const text = await err.text();
  check("bad input gives no stack trace", !/\bat \S+ \(|node_modules|\.ts:\d+/.test(text), `${err.status}`);

  if (bucket) {
    const direct = await get(`https://${bucket}.s3.amazonaws.com/_next/static/`);
    check("static bucket is not publicly readable", [403, 404].includes(direct.status), String(direct.status));
    const list = await get(`https://${bucket}.s3.amazonaws.com/?list-type=2`);
    check("static bucket cannot be listed", [403, 404].includes(list.status), String(list.status));
  }

  if (burst) {
    const codes = await Promise.all(Array.from({ length: 300 }, () => get(`${site}/api/health`).then((r) => r.status).catch(() => 0)));
    const throttled = codes.filter((c) => c === 429 || c === 403).length;
    check("a burst of 300 requests is throttled", throttled > 0, `${throttled} refused of 300`);
  }
}

async function tokenChecks(site: string) {
  const { getDb } = await import("../src/db");
  const { getIdentity } = await import("../src/lib/identity");
  const { createUserItem, deleteUser } = await import("../src/lib/users");
  const { createWallet, getAccount } = await import("../src/lib/wallet");
  if (!process.env.TABLE_PREFIX?.includes("dev")) throw new Error("TABLE_PREFIX must be a dev stack. Refusing to create test users.");
  const db = await getDb(), idp = getIdentity();
  const run = randomBytes(4).toString("hex"), password = `${randomBytes(12).toString("base64url")}aA1!`;
  const make = async (n: string) => {
    const email = `sec-${run}-${n}@example.com`;
    const id = await idp.createConfirmedUser(email, password, `Security ${n}`, false);
    await createUserItem(db, { id, email, name: `Security ${n}` });
    await createWallet(db, id, 1_000_000, "USD");
    return { id, tokens: await idp.signIn(email, password) };
  };
  const users: string[] = [];
  try {
    const a = await make("a"), b = await make("b");
    users.push(a.id, b.id);
    const trade = (token: string, payload: unknown) => get(`${site}/v1/trade`, { method: "POST", headers: { "content-type": "application/json", authorization: token }, body: JSON.stringify(payload) });
    const order = { symbol: "BTC-USD", side: "buy", quantity: 0.0001 };

    check("an access token is refused (ID token required)", [401, 403].includes((await trade(a.tokens.accessToken, { ...order, requestId: `sec-${run}-1` })).status));
    const before = (await getAccount(db, b.id)).cashCents;
    const r = await trade(a.tokens.idToken, { ...order, userId: b.id, requestId: `sec-${run}-2` });
    check("a valid token reaches the trade function", [200, 503].includes(r.status), String(r.status));
    check("a user id in the body cannot move another user's money", (await getAccount(db, b.id)).cashCents === before);
    if (r.status === 200) check("the token's own account was charged", (await getAccount(db, a.id)).cashCents < 1_000_000);
    check("a malformed order is a 400", (await trade(a.tokens.idToken, { symbol: "BTC-USD", side: "sideways", quantity: -3 })).status === 400);
    check("a trade token cannot be replayed against another order", (await trade(a.tokens.idToken, { ...order, quantity: 0.0002, requestId: `sec-${run}-2` })).status === (r.status === 200 ? 409 : 503));
  } finally {
    for (const id of users) await deleteUser(db, id, id, idp).catch((e) => console.error("cleanup failed", id, e instanceof Error ? e.message : e));
  }
}

async function main() {
  const site = arg("site")?.replace(/\/$/, "");
  if (!site?.startsWith("https://")) throw new Error("Pass --site https://<cloudfront domain>");
  await publicChecks(site, arg("bucket"), process.argv.includes("--burst"));
  if (process.env.TABLE_PREFIX && process.env.COGNITO_USER_POOL_ID && process.env.COGNITO_CLIENT_ID) await tokenChecks(site);
  else console.log("\nSkipping token checks: set TABLE_PREFIX, COGNITO_USER_POOL_ID and COGNITO_CLIENT_ID (and AWS credentials) to run them.");
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
  if (failed.length) console.log(`FAILED:\n${failed.map((f) => `  - ${f.name} ${f.detail}`).join("\n")}`);
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
