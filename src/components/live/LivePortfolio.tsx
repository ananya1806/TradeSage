"use client";

import { ForecastChip } from "@/components/forecast/ForecastChip";
import Link from "next/link";
import { CompanyLogo } from "@/components/CompanyLogo";
import { useLiveQuotes } from "@/lib/live";
import type { LiveQuote } from "@/lib/liveTypes";
import type { Holding } from "@/lib/portfolio";
import { formatMoney, formatPct, formatPrice, formatQty, formatSignedMoney } from "@/lib/money";
import { FlashValue, LivePrice } from "./LivePrice";

type Base = { currency: string; cashCents: number; netDepositsCents: number; realizedPnlCents: number; holdings: Holding[] };

/** Revalues holdings in the browser on every price tick (FX is fixed for the session). */
export function useLivePortfolio(base: Base, initial?: Record<string, LiveQuote>) {
  const quotes = useLiveQuotes(base.holdings.map((h) => h.symbol), initial);
  const rows = base.holdings.map((h) => {
    const price = quotes.get(h.symbol)?.p ?? h.price;
    const marketValueCents = Math.round(price * h.quantity * h.fxRate * 100);
    const unrealizedPnlCents = marketValueCents - h.costBasisCents;
    return {
      ...h,
      price,
      marketValueCents,
      unrealizedPnlCents,
      unrealizedPct: h.costBasisCents ? (unrealizedPnlCents / h.costBasisCents) * 100 : 0,
      dayPnlCents: Math.round((price - h.dayBasePrice) * h.quantity * h.fxRate * 100),
    };
  });
  const holdingsValueCents = rows.reduce((a, r) => a + r.marketValueCents, 0);
  const equityCents = base.cashCents + holdingsValueCents;
  const totalPnlCents = equityCents - base.netDepositsCents;
  return {
    rows: rows.map((r) => ({ ...r, weightPct: equityCents ? (r.marketValueCents / equityCents) * 100 : 0 })),
    holdingsValueCents,
    equityCents,
    totalPnlCents,
    totalReturnPct: base.netDepositsCents > 0 ? (totalPnlCents / base.netDepositsCents) * 100 : 0,
    unrealizedPnlCents: rows.reduce((a, r) => a + r.unrealizedPnlCents, 0),
    dayPnlCents: rows.reduce((a, r) => a + r.dayPnlCents, 0),
  };
}

const tone = (n: number) => (n > 0 ? "text-gain" : n < 0 ? "text-loss" : "text-muted");

function Card({ label, value, raw, sub, subTone }: { label: string; value: string; raw: number; sub?: string; subTone?: number }) {
  return (
    <div className="card card-pad">
      <p className="label">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-[28px]"><FlashValue value={raw}>{value}</FlashValue></p>
      {sub && <p className={`num mt-1 text-sm ${subTone != null ? tone(subTone) : "text-muted"}`}>{sub}</p>}
    </div>
  );
}

export function LiveAccountStats({ base, variant }: { base: Base; variant: "dashboard" | "portfolio" }) {
  const p = useLivePortfolio(base);
  const cur = base.currency;
  if (variant === "dashboard") {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card label="Account value" value={formatMoney(p.equityCents, cur)} raw={p.equityCents} sub={`${formatSignedMoney(p.totalPnlCents, cur)} (${formatPct(p.totalReturnPct)}) all time`} subTone={p.totalPnlCents} />
        <Card label="Today" value={formatSignedMoney(p.dayPnlCents, cur)} raw={p.dayPnlCents} sub="Open positions" subTone={p.dayPnlCents} />
        <Card label="Cash" value={formatMoney(base.cashCents, cur)} raw={base.cashCents} sub="Buying power" />
        <Card label="Unrealised / realised" value={formatSignedMoney(p.unrealizedPnlCents, cur)} raw={p.unrealizedPnlCents} sub={`${formatSignedMoney(base.realizedPnlCents, cur)} realised`} subTone={base.realizedPnlCents} />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Card label="Account value" value={formatMoney(p.equityCents, cur)} raw={p.equityCents} sub={`${formatPct(p.totalReturnPct)} total return`} subTone={p.totalPnlCents} />
      <Card label="Invested" value={formatMoney(p.holdingsValueCents, cur)} raw={p.holdingsValueCents} sub={`${formatMoney(base.cashCents, cur)} cash`} />
      <Card label="Today" value={formatSignedMoney(p.dayPnlCents, cur)} raw={p.dayPnlCents} sub="Day P&L" subTone={p.dayPnlCents} />
      <Card label="Total P&L" value={formatSignedMoney(p.totalPnlCents, cur)} raw={p.totalPnlCents} sub={`${formatSignedMoney(base.realizedPnlCents, cur)} realised`} subTone={p.totalPnlCents} />
    </div>
  );
}

export function LiveHoldingsTable({ base, limit, compact = false }: { base: Base; limit?: number; compact?: boolean }) {
  const p = useLivePortfolio(base);
  const cur = base.currency;
  const rows = limit ? p.rows.slice(0, limit) : p.rows;
  return (
    <div className="overflow-x-auto">
      <table className={`w-full ${compact ? "min-w-[520px]" : "min-w-[820px]"}`}>
        <thead className="border-b border-line">
          <tr>
            <th className="th">Symbol</th>
            <th className="th text-right">Qty</th>
            {!compact && <th className="th text-right">Avg price</th>}
            <th className="th text-right">Last</th>
            <th className="th text-right">Value ({cur})</th>
            {!compact && <th className="th text-right">Today</th>}
            <th className="th text-right">P&amp;L</th>
            {!compact && <th className="th text-right">Weight</th>}
            {!compact && <th className="th" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((h) => (
            <tr key={h.symbol} className="hover:bg-surface-2/60">
              <td className="td"><div className="flex items-center gap-3"><CompanyLogo symbol={h.symbol} name={h.name} size={28} /><div className="min-w-0"><Link prefetch={false} href={`/stocks/${encodeURIComponent(h.symbol)}`} className="font-semibold hover:text-brand">{h.symbol}</Link><span className="block max-w-[200px] truncate text-xs text-muted">{compact ? `${h.market} · ${h.currency}` : `${h.name} · ${h.market}`}</span>{!compact && <ForecastChip symbol={h.symbol} currency={h.currency} />}</div></div></td>
              <td className="td num text-right">{formatQty(h.quantity)}</td>
              {!compact && <td className="td num text-right">{formatPrice(h.avgPrice, h.currency)}</td>}
              <td className="td text-right"><LivePrice symbol={h.symbol} /></td>
              <td className="td text-right"><FlashValue value={h.marketValueCents}>{formatMoney(h.marketValueCents, cur)}</FlashValue></td>
              {!compact && <td className={`td num text-right ${tone(h.dayPnlCents)}`}>{formatSignedMoney(h.dayPnlCents, cur)}</td>}
              <td className={`td num text-right ${tone(h.unrealizedPnlCents)}`}><FlashValue value={h.unrealizedPnlCents}>{formatSignedMoney(h.unrealizedPnlCents, cur)}</FlashValue><span className="block text-xs">{formatPct(h.unrealizedPct)}</span></td>
              {!compact && <td className="td num text-right text-muted">{h.weightPct.toFixed(1)}%</td>}
              {!compact && <td className="td text-right"><Link prefetch={false} href={`/stocks/${encodeURIComponent(h.symbol)}`} className="btn-ghost btn-sm">Trade</Link></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Unrealised P&L of one position, live. */
export function LivePositionPnl({ symbol, quantity, costBasisCents, fxRate, currency, initial }: { symbol: string; quantity: number; costBasisCents: number; fxRate: number; currency: string; initial?: LiveQuote }) {
  const q = useLiveQuotes([symbol], initial ? [initial] : undefined).get(symbol);
  if (!q) return null;
  const pnl = Math.round(q.p * quantity * fxRate * 100) - costBasisCents;
  return <span className={tone(pnl)}><FlashValue value={pnl}>{formatSignedMoney(pnl, currency)}</FlashValue></span>;
}
