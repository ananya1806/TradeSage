import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { updateItem } from "@/db/dynamo";
import { activeAlertSymbols, listAlerts, putAlert } from "@/lib/alerts";
import { alertEmailContent, type SendEmail } from "@/lib/alertEmail";
import { createTestDb, createTestUser, fixedQuote } from "@/test/db";
import type { Quote } from "@/lib/market/types";
import { handleJobEvent, runJob } from "./handler";

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
  vi.stubEnv("ALERT_FROM_EMAIL", "alerts@tradesage.test");
  vi.stubEnv("SITE_URL", "https://site.test");
});
afterEach(() => vi.unstubAllEnvs());

const alertFor = (userId: string, symbol: string, condition: "above" | "below", price: number, note: string | null = null) =>
  putAlert(db, { id: crypto.randomUUID(), userId, symbol, condition, price, note, status: "active", triggeredPrice: null, triggeredAt: null, seen: false, createdAt: new Date() });
const quotesAt = (prices: Record<string, number>) => async (symbols: string[]) =>
  new Map<string, Quote>(await Promise.all(symbols.map(async (s) => [s, await fixedQuote(prices[s] ?? 100)(s)] as const)));

describe("alerts job", () => {
  it("fires alerts with nobody browsing, emails the owner once, and not again", async () => {
    const me = await createTestUser(db, 1_000_000);
    const other = await createTestUser(db, 1_000_000);
    await alertFor(me, "AAPL", "above", 110, "take profit");
    await alertFor(other, "AAPL", "above", 150);
    await alertFor(me, "MSFT", "below", 90);
    const send = vi.fn<SendEmail>(async () => {});
    const run = () => runJob(db, "alerts", { quotes: quotesAt({ AAPL: 112, MSFT: 95 }), send });

    expect(await run()).toEqual({ symbols: 2, fired: 1 });
    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][0];
    expect(mail.from).toBe("alerts@tradesage.test");
    expect(mail.subject).toContain("AAPL");
    expect(mail.text).toContain("take profit");
    expect(mail.text).toContain("https://site.test/alerts");
    expect((await listAlerts(db, me)).filter((a) => a.status === "triggered")).toHaveLength(1);

    await run();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("two overlapping runs email an alert once", async () => {
    const me = await createTestUser(db, 1_000_000);
    await alertFor(me, "AAPL", "above", 110);
    const send = vi.fn<SendEmail>(async () => {});
    await Promise.all([1, 2, 3].map(() => runJob(db, "alerts", { quotes: quotesAt({ AAPL: 120 }), send })));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("still fires the alert when sending fails or no sender is configured", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const me = await createTestUser(db, 1_000_000);
    await alertFor(me, "AAPL", "above", 110);
    await alertFor(me, "MSFT", "above", 110);
    const failing = vi.fn<SendEmail>(async () => { throw new Error("MessageRejected"); });
    expect(await runJob(db, "alerts", { quotes: quotesAt({ AAPL: 120, MSFT: 50 }), send: failing })).toMatchObject({ fired: 1 });
    vi.stubEnv("ALERT_FROM_EMAIL", "");
    const send = vi.fn<SendEmail>(async () => {});
    expect(await runJob(db, "alerts", { quotes: quotesAt({ AAPL: 120, MSFT: 120 }), send })).toMatchObject({ fired: 1 });
    expect(send).not.toHaveBeenCalled();
    expect((await listAlerts(db, me)).every((a) => a.status === "triggered")).toBe(true);
  });

  it("does not email a disabled account", async () => {
    const me = await createTestUser(db, 1_000_000);
    await updateItem(db, "users", { id: me }, { set: { disabled: true } });
    await alertFor(me, "AAPL", "above", 110);
    const send = vi.fn<SendEmail>(async () => {});
    await runJob(db, "alerts", { quotes: quotesAt({ AAPL: 120 }), send });
    expect(send).not.toHaveBeenCalled();
  });

  it("does nothing, and fetches no prices, when there are no active alerts", async () => {
    const quotes = vi.fn(quotesAt({}));
    expect(await runJob(db, "alerts", { quotes })).toEqual({ symbols: 0, fired: 0 });
    expect(quotes).not.toHaveBeenCalled();
  });

  it("lists each symbol with an active alert once", async () => {
    const me = await createTestUser(db, 1_000_000);
    await alertFor(me, "AAPL", "above", 110);
    await alertFor(me, "AAPL", "below", 90);
    await alertFor(me, "MSFT", "above", 500);
    expect((await activeAlertSymbols(db)).sort()).toEqual(["AAPL", "MSFT"]);
  });
});

describe("sweep job and events", () => {
  it("runs the sweep with nothing to do", async () => {
    expect(await handleJobEvent(db, { job: "sweep" })).toEqual({ filled: 0, resolved: 0, reopened: 0 });
  });
  it("rejects an unknown or missing job", async () => {
    await expect(handleJobEvent(db, { job: "nope" })).rejects.toThrow(/Unknown job/);
    await expect(handleJobEvent(db, {})).rejects.toThrow(/Missing job/);
    await expect(handleJobEvent(db, null)).rejects.toThrow(/Missing job/);
  });
});

describe("alertEmailContent", () => {
  it("leaves out the note and link when there are none", () => {
    const { subject, text } = alertEmailContent({ symbol: "AAPL", condition: "below", price: 90, note: null }, 89);
    expect(subject).toBe("TradeSage alert: AAPL is below 90");
    expect(text).not.toMatch(/note|Open TradeSage/);
    expect(text).toContain("Latest price: 89");
  });
});
