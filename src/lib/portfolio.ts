import { asc, eq, gte, and } from "drizzle-orm";
import type { Db } from "@/db";
import { cashLedger, positions, trades } from "@/db/schema";
import { getCandles, getQuotes, inferMarket } from "./market";
import { MARKETS, findInstrument } from "./market/catalog";
import { getFxRate } from "./market/fx";
import { currencyEpoch, getAccount, getNetDepositsCents } from "./wallet";

const DAY = 86_400;

export type Holding = {
  symbol: string;
  name: string;
  market: string;
  sector: string;
  currency: string;
  quantity: number;
  /** Native prices (instrument currency). */
  avgPrice: number;
  price: number;
  changePct: number;
  /** Account-currency minor units. */
  marketValueCents: number;
  costBasisCents: number;
  unrealizedPnlCents: number;
  unrealizedPct: number;
  dayPnlCents: number;
  weightPct: number;
  source: "live" | "simulated";
  /** Account-currency units per instrument-currency unit, for live revaluation in the browser. */
  fxRate: number;
  /** The price today's P&L is measured from (previous close, or cost if bought today). */
  dayBasePrice: number;
};

export type PortfolioSummary = {
  currency: string;
  cashCents: number;
  holdings: Holding[];
  holdingsValueCents: number;
  equityCents: number;
  netDepositsCents: number;
  unrealizedPnlCents: number;
  realizedPnlCents: number;
  totalPnlCents: number;
  totalReturnPct: number;
  dayPnlCents: number;
  tradeCount: number;
  byMarket: { label: string; value: number }[];
  byCurrency: { label: string; value: number }[];
};

export async function getPortfolioSummary(db: Db, userId: string): Promise<PortfolioSummary> {
  const { cashCents, currency } = await getAccount(db, userId);
  const rows = await db.select().from(positions).where(eq(positions.userId, userId));
  const quotes = await getQuotes(rows.map((r) => r.symbol));
  const fxRates = new Map<string, number>();
  for (const cur of new Set(rows.map((r) => quotes.get(r.symbol)?.currency ?? r.currency))) {
    fxRates.set(cur, (await getFxRate(cur, currency)).rate);
  }

  const epoch = await currencyEpoch(db, userId);
  const tradeRows = await db
    .select({ realized: trades.realizedPnlCents })
    .from(trades)
    .where(epoch ? and(eq(trades.userId, userId), gte(trades.createdAt, epoch)) : eq(trades.userId, userId));
  const realizedPnlCents = tradeRows.reduce((s, t) => s + t.realized, 0);
  const netDepositsCents = await getNetDepositsCents(db, userId);

  const startOfToday = new Date().setUTCHours(0, 0, 0, 0);
  const priced = rows.map((r) => {
    const q = quotes.get(r.symbol);
    const cur = q?.currency ?? r.currency;
    const fx = fxRates.get(cur) ?? 1;
    const price = q?.price ?? (r.quantity ? r.costNative / r.quantity : 0);
    const marketValueCents = Math.round(price * r.quantity * fx * 100);
    const unrealizedPnlCents = marketValueCents - r.costBasisCents;
    // A position opened today is measured from what was paid, not from yesterday's close.
    const openedToday = r.openedAt.getTime() >= startOfToday;
    const prev = openedToday && r.quantity ? r.costNative / r.quantity : (q?.prevClose ?? price);
    const known = findInstrument(r.symbol);
    const market = inferMarket(r.symbol);
    return {
      symbol: r.symbol,
      name: q?.name ?? known?.name ?? r.symbol,
      market: MARKETS.find((m) => m.id === market)?.short ?? market,
      sector: known?.sector ?? "Other",
      currency: cur,
      quantity: r.quantity,
      avgPrice: r.quantity ? r.costNative / r.quantity : 0,
      price,
      changePct: q?.changePct ?? 0,
      marketValueCents,
      costBasisCents: r.costBasisCents,
      unrealizedPnlCents,
      unrealizedPct: r.costBasisCents ? (unrealizedPnlCents / r.costBasisCents) * 100 : 0,
      dayPnlCents: Math.round((price - prev) * r.quantity * fx * 100),
      source: q?.source ?? ("simulated" as const),
      fxRate: fx,
      dayBasePrice: prev,
    };
  });

  const holdingsValueCents = priced.reduce((s, h) => s + h.marketValueCents, 0);
  const equityCents = cashCents + holdingsValueCents;
  const totalPnlCents = equityCents - netDepositsCents;
  const holdings: Holding[] = priced
    .map((h) => ({ ...h, weightPct: equityCents ? (h.marketValueCents / equityCents) * 100 : 0 }))
    .sort((a, b) => b.marketValueCents - a.marketValueCents);

  const group = (key: (h: Holding) => string) => {
    const m = new Map<string, number>();
    for (const h of holdings) m.set(key(h), (m.get(key(h)) ?? 0) + h.marketValueCents);
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  };

  return {
    currency,
    cashCents,
    holdings,
    holdingsValueCents,
    equityCents,
    netDepositsCents,
    unrealizedPnlCents: priced.reduce((s, h) => s + h.unrealizedPnlCents, 0),
    realizedPnlCents,
    totalPnlCents,
    totalReturnPct: netDepositsCents > 0 ? (totalPnlCents / netDepositsCents) * 100 : 0,
    dayPnlCents: priced.reduce((s, h) => s + h.dayPnlCents, 0),
    tradeCount: tradeRows.length,
    byMarket: [{ label: "Cash", value: cashCents }, ...group((h) => h.market)],
    byCurrency: [{ label: `Cash (${currency})`, value: cashCents }, ...group((h) => h.currency)],
  };
}

/** `flow` is money added or removed that day (grants, refills, debits), excluded from returns. */
export type SeriesPoint = { time: number; value: number; flow: number };

/**
 * Account value per day, rebuilt from the cash ledger, trade history and daily closes, so it
 * reconciles with holdings without a snapshot job. Historic holdings are valued at today's FX rate.
 */
export async function getPortfolioSeries(db: Db, userId: string, days: number): Promise<SeriesPoint[]> {
  const { currency } = await getAccount(db, userId);
  const epoch = await currencyEpoch(db, userId);
  const tradeRows = await db.select().from(trades).where(eq(trades.userId, userId)).orderBy(asc(trades.createdAt));
  const ledgerRows = await db
    .select({ at: cashLedger.createdAt, balance: cashLedger.balanceAfterCents, currency: cashLedger.currency, kind: cashLedger.kind, amount: cashLedger.amountCents })
    .from(cashLedger)
    .where(eq(cashLedger.userId, userId))
    .orderBy(asc(cashLedger.createdAt));

  const todayIdx = Math.floor(Date.now() / 1000 / DAY);
  const firstIdx = Math.floor((ledgerRows[0]?.at.getTime() ?? Date.now()) / 1000 / DAY);
  const epochIdx = epoch ? Math.floor(epoch.getTime() / 1000 / DAY) : -Infinity;
  const startIdx = Math.max(todayIdx - days, firstIdx, epochIdx);

  const symbols = [...new Set(tradeRows.map((t) => t.symbol))];
  const closes = new Map<string, Map<number, number>>();
  const fx = new Map<string, number>();
  await Promise.all(
    symbols.map(async (s) => {
      const m = new Map<number, number>();
      try {
        const { candles } = await getCandles(s, "1D");
        for (const c of candles) m.set(Math.floor(c.time / DAY), c.close);
      } catch {
        // No verifiable history for this symbol: it is valued at its trade price instead.
      }
      closes.set(s, m);
    }),
  );
  for (const cur of new Set(tradeRows.map((t) => t.currency))) fx.set(cur, (await getFxRate(cur, currency)).rate);

  const lastPrice = new Map<string, number>();
  const qty = new Map<string, number>();
  const curOf = new Map<string, string>();
  for (const t of tradeRows) {
    if (!lastPrice.has(t.symbol)) lastPrice.set(t.symbol, t.price);
    curOf.set(t.symbol, t.currency);
  }

  const out: SeriesPoint[] = [];
  let ti = 0;
  let li = 0;
  let cash = 0;
  for (let idx = Math.min(startIdx, todayIdx); idx <= todayIdx; idx++) {
    const end = (idx + 1) * DAY * 1000 - 1;
    let flow = 0;
    while (li < ledgerRows.length && ledgerRows[li].at.getTime() <= end) {
      const row = ledgerRows[li];
      if (row.currency === currency) {
        cash = row.balance;
        if (row.kind !== "trade_buy" && row.kind !== "trade_sell") flow += row.kind === "fx_conversion" ? row.balance : row.amount;
      }
      li++;
    }
    while (ti < tradeRows.length && tradeRows[ti].createdAt.getTime() <= end) {
      const t = tradeRows[ti];
      qty.set(t.symbol, (qty.get(t.symbol) ?? 0) + (t.side === "buy" ? t.quantity : -t.quantity));
      ti++;
    }
    let holdings = 0;
    for (const [s, q] of qty) {
      const c = closes.get(s)?.get(idx);
      if (c != null) lastPrice.set(s, c);
      holdings += (lastPrice.get(s) ?? 0) * q * (fx.get(curOf.get(s) ?? currency) ?? 1) * 100;
    }
    out.push({ time: idx * DAY, value: Math.round(cash + holdings), flow });
  }
  return out;
}
