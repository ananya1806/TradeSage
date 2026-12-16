import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { updateItem } from "@/db/dynamo";
import { getAccount } from "@/lib/wallet";
import { listPositions } from "@/lib/store";
import { createTestDb, createTestUser, fixedFx, fixedQuote } from "@/test/db";
import { handleEvent } from "./handler";

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

const deps = [fixedQuote(100), fixedFx] as const;
const http = (claims: Record<string, unknown> | null, payload: unknown, base64 = false) => ({
  isBase64Encoded: base64,
  body: base64 ? Buffer.from(JSON.stringify(payload)).toString("base64") : JSON.stringify(payload),
  requestContext: { authorizer: claims ? { claims } : null },
});
const idClaims = (sub: string) => ({ sub, token_use: "id" });
const order = { symbol: "AAPL", side: "buy", quantity: 2 };

describe("trade function: API Gateway events", () => {
  it("trades for the user named by the verified token and ignores the body's user", async () => {
    const me = await createTestUser(db, 100_000);
    const other = await createTestUser(db, 100_000);
    const res = (await handleEvent(db, http(idClaims(me), { ...order, userId: other }, true), [...deps])) as { statusCode: number; body: string };
    expect(res.statusCode).toBe(200);
    expect((await getAccount(db, me)).cashCents).toBe(100_000 - 20_000);
    expect((await getAccount(db, other)).cashCents).toBe(100_000);
    expect(await listPositions(db, other)).toHaveLength(0);
  });

  it("answers 401 without claims and for a token that is not an ID token", async () => {
    const me = await createTestUser(db, 100_000);
    for (const claims of [null, { sub: me }, { sub: me, token_use: "access" }]) {
      const res = (await handleEvent(db, http(claims, order), [...deps])) as { statusCode: number };
      expect(res.statusCode).toBe(401);
    }
    expect((await getAccount(db, me)).cashCents).toBe(100_000);
  });

  it("answers 400 for a malformed body", async () => {
    const me = await createTestUser(db, 100_000);
    for (const payload of [{ ...order, quantity: -1 }, { ...order, side: "hold" }, { symbol: "AAPL" }, "nope"]) {
      const res = (await handleEvent(db, http(idClaims(me), payload), [...deps])) as { statusCode: number };
      expect(res.statusCode).toBe(400);
    }
    const garbage = (await handleEvent(db, { body: "{not json", requestContext: { authorizer: { claims: idClaims(me) } } }, [...deps])) as { statusCode: number };
    expect(garbage.statusCode).toBe(400);
  });

  it("maps business refusals to status codes", async () => {
    const me = await createTestUser(db, 1_000);
    const broke = (await handleEvent(db, http(idClaims(me), order), [...deps])) as { statusCode: number; body: string };
    expect(broke.statusCode).toBe(422);
    expect(JSON.parse(broke.body).code).toBe("INSUFFICIENT_FUNDS");
    const ghost = (await handleEvent(db, http(idClaims("no-such-user"), order), [...deps])) as { statusCode: number };
    expect(ghost.statusCode).toBe(404);
  });

  it("refuses a disabled account", async () => {
    const me = await createTestUser(db, 100_000);
    await updateItem(db, "users", { id: me }, { set: { disabled: true } });
    const res = (await handleEvent(db, http(idClaims(me), order), [...deps])) as { statusCode: number };
    expect(res.statusCode).toBe(403);
    expect((await getAccount(db, me)).cashCents).toBe(100_000);
  });

  it("a repeated request id trades once and returns the first result", async () => {
    const me = await createTestUser(db, 100_000);
    const send = () => handleEvent(db, http(idClaims(me), { ...order, requestId: "req-abcdef123" }), [...deps]) as Promise<{ statusCode: number; body: string }>;
    const [a, b, c] = await Promise.all([send(), send(), send()]);
    expect([a.statusCode, b.statusCode, c.statusCode]).toEqual([200, 200, 200]);
    expect((await getAccount(db, me)).cashCents).toBe(80_000);
    const ids = new Set([a, b, c].map((r) => JSON.parse(r.body).trade.id));
    expect(ids.size).toBe(1);
    const reused = (await handleEvent(db, http(idClaims(me), { ...order, quantity: 5, requestId: "req-abcdef123" }), [...deps])) as { statusCode: number };
    expect(reused.statusCode).toBe(409);
  });
});

describe("trade function: direct invoke from the web function", () => {
  it("trades for the user id it is given", async () => {
    const me = await createTestUser(db, 100_000);
    const out = await handleEvent(db, { userId: me, ...order }, [...deps]);
    expect(out).toMatchObject({ ok: true, trade: { symbol: "AAPL", totalCents: 20_000 } });
    expect((await getAccount(db, me)).cashCents).toBe(80_000);
  });

  it("does not treat an HTTP-shaped event as a direct invoke", async () => {
    const me = await createTestUser(db, 100_000);
    const forged = { userId: me, ...order, requestContext: {}, body: "{}" };
    const res = (await handleEvent(db, forged, [...deps])) as { statusCode: number };
    expect(res.statusCode).toBe(401);
    expect((await getAccount(db, me)).cashCents).toBe(100_000);
  });

  it("rejects events it does not recognise", async () => {
    expect(await handleEvent(db, { hello: "world" })).toMatchObject({ ok: false, code: "BAD_REQUEST" });
    expect(await handleEvent(db, null)).toMatchObject({ ok: false, code: "BAD_REQUEST" });
  });

  it("20 parallel orders for one user never overspend", async () => {
    const me = await createTestUser(db, 100_000); // $1,000 buys 10 shares at $100
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => handleEvent(db, { userId: me, symbol: "AAPL", side: "buy", quantity: 1, requestId: `order-${i}-abcdef` }, [...deps]) as Promise<{ ok: boolean }>),
    );
    const filled = results.filter((r) => r.ok).length;
    expect(filled).toBeGreaterThan(0);
    expect(filled).toBeLessThanOrEqual(10);
    expect((await getAccount(db, me)).cashCents).toBe(100_000 - filled * 10_000);
  });
});
