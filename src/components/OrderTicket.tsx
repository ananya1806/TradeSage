"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { placeOrderAction } from "@/actions/trade";
import { FormMessage, Submit } from "./ActionForm";
import { useLiveQuote } from "@/lib/live";
import type { LiveQuote } from "@/lib/liveTypes";
import { formatMoney, formatPrice, formatQty } from "@/lib/money";

type Props = {
  symbol: string;
  initial?: LiveQuote;
  currency: string;
  accountCurrency: string;
  /** Account-currency units per 1 instrument-currency unit. */
  fxRate: number;
  cashCents: number;
  held: number;
  fractional: boolean;
  tradable: boolean;
};

export function OrderTicket({ symbol, initial, currency, accountCurrency, fxRate, cashCents, held, fractional, tradable }: Props) {
  const [state, formAction] = useActionState(placeOrderAction, null);
  const q = useLiveQuote(symbol, initial);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [type, setType] = useState<"market" | "limit" | "stop">("market");
  const [qty, setQty] = useState(fractional ? "0.1" : "1");
  const [price, setPrice] = useState("");
  const [bracket, setBracket] = useState(false);
  // One id per intended order: a double click or a retry resends the same id and cannot trade twice.
  // It is created in the browser after load (not during render) and replaced once an order succeeds.
  const [requestId, setRequestId] = useState("");
  const lastState = useRef(state);
  useEffect(() => {
    setRequestId(crypto.randomUUID());
  }, []);
  useEffect(() => {
    if (state !== lastState.current && state?.ok) setRequestId(crypto.randomUUID());
    lastState.current = state;
  }, [state]);

  // The chart's right-click menu can pre-fill a limit order at the clicked price.
  useEffect(() => {
    const onPrefill = (e: Event) => {
      const d = (e as CustomEvent<{ symbol: string; side: "buy" | "sell"; type: "limit" | "stop"; price: number }>).detail;
      if (d?.symbol !== symbol) return;
      setSide(d.side);
      setType(d.type);
      setPrice(String(d.price));
    };
    window.addEventListener("ts:prefill-order", onPrefill);
    return () => window.removeEventListener("ts:prefill-order", onPrefill);
  }, [symbol]);

  if (!tradable) {
    return (
      <div className="card card-pad text-sm text-muted">
        Indices can&apos;t be traded directly. Search for an ETF or future that tracks this index, such as SPY for the S&amp;P 500 or NIFTYBEES.NS for the Nifty 50.
      </div>
    );
  }

  const last = q?.p ?? 0;
  const n = Number(qty);
  const px = type === "market" ? last : Number(price) || last;
  const nativeTotal = Number.isFinite(n) && n > 0 ? n * px : 0;
  const acctCents = Math.round(nativeTotal * fxRate * 100);
  const maxBuy = last > 0 ? cashCents / 100 / fxRate / last : 0;
  const foreign = currency !== accountCurrency;
  const closed = !!q && q.st !== "open" && q.src === "live";

  return (
    <form action={formAction} className="card card-pad space-y-4">
      <input type="hidden" name="symbol" value={symbol} />
      <input type="hidden" name="side" value={side} />
      <input type="hidden" name="requestId" value={requestId} />
      {closed && (
        <p className="rounded-lg border border-amber-300/30 bg-amber-300/5 px-3 py-2 text-xs leading-relaxed text-amber-200">
          Market {q?.st === "pre" ? "pre-open" : q?.st === "post" ? "after hours" : "closed"}. Market orders are queued as after-market orders and fill at the next session&apos;s opening price. Limit and stop orders wait for the session.
        </p>
      )}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1" role="tablist" aria-label="Side">
        {(["buy", "sell"] as const).map((s) => (
          <button key={s} type="button" role="tab" aria-selected={side === s} onClick={() => setSide(s)} className={`h-9 cursor-pointer rounded-lg text-sm font-semibold capitalize transition-colors ${side === s ? (s === "buy" ? "bg-gain text-[#03140a]" : "bg-loss text-white") : "text-muted hover:text-ink"}`}>
            {s}
          </button>
        ))}
      </div>

      <div className="flex gap-1 text-xs" role="radiogroup" aria-label="Order type">
        {(["market", "limit", "stop"] as const).map((t) => (
          <label key={t} className={`flex-1 cursor-pointer rounded-lg border px-2 py-1.5 text-center font-medium capitalize transition-colors ${type === t ? "border-brand/50 bg-brand/10 text-ink" : "border-line text-muted hover:text-ink"}`}>
            <input type="radio" name="orderType" value={t} checked={type === t} onChange={() => setType(t)} className="sr-only" />
            {t}
          </label>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted">
          Quantity
          <input name="quantity" inputMode="decimal" autoComplete="off" value={qty} onChange={(e) => setQty(e.target.value.replace(fractional ? /[^\d.]/g : /\D/g, "").slice(0, 14))} className="input num mt-1 h-10 text-base" />
        </label>
        <label className="text-xs text-muted">
          {type === "market" ? "Market price" : type === "limit" ? "Limit price" : "Stop price"}
          {type === "market" ? (
            <output className="num mt-1 flex h-10 items-center rounded-xl border border-line bg-surface-2/50 px-3 text-base text-ink">{last ? formatPrice(last) : "–"}</output>
          ) : (
            <input name="price" inputMode="decimal" autoComplete="off" value={price} placeholder={last ? formatPrice(last) : ""} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))} className="input num mt-1 h-10 text-base" />
          )}
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {side === "buy" ? (
          [0.25, 0.5, 1].map((f) => (
            <button key={f} type="button" className="tool-btn border-line" onClick={() => setQty(fractional ? (Math.floor(maxBuy * f * 1e6) / 1e6).toString() : String(Math.max(1, Math.floor(maxBuy * f))))}>
              {f === 1 ? "Max" : `${f * 100}%`}
            </button>
          ))
        ) : held > 0 ? (
          [0.5, 1].map((f) => (
            <button key={f} type="button" className="tool-btn border-line" onClick={() => setQty(fractional ? String(Math.floor(held * f * 1e8) / 1e8) : String(Math.max(1, Math.floor(held * f))))}>
              {f === 1 ? "All" : "Half"}
            </button>
          ))
        ) : (
          <span className="text-xs text-faint">You don&apos;t hold {symbol}.</span>
        )}
      </div>

      {side === "buy" && type === "market" && (
        <div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={bracket} onChange={(e) => setBracket(e.target.checked)} className="size-4 accent-[#22c55e]" />
            Add stop-loss / take-profit
          </label>
          {bracket && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="text-xs text-muted">Stop-loss<input name="stopLoss" inputMode="decimal" placeholder={last ? formatPrice(last * 0.95) : ""} className="input num mt-1 h-10" /></label>
              <label className="text-xs text-muted">Take-profit<input name="takeProfit" inputMode="decimal" placeholder={last ? formatPrice(last * 1.1) : ""} className="input num mt-1 h-10" /></label>
            </div>
          )}
        </div>
      )}

      <dl className="space-y-1.5 rounded-xl bg-surface-2/60 p-3 text-sm">
        <div className="flex justify-between"><dt className="text-muted">Estimated {side === "buy" ? "cost" : "proceeds"}</dt><dd className="num font-medium">{formatMoney(acctCents, accountCurrency)}</dd></div>
        {foreign && <div className="flex justify-between text-xs"><dt className="text-faint">In {currency}</dt><dd className="num text-muted">{formatPrice(nativeTotal, currency)} · FX {fxRate.toPrecision(5)}</dd></div>}
        <div className="flex justify-between"><dt className="text-muted">Cash available</dt><dd className="num">{formatMoney(cashCents, accountCurrency)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted">You hold</dt><dd className="num">{formatQty(held)}</dd></div>
      </dl>

      <Submit className={`${side === "buy" ? "btn-buy" : "btn-sell"} w-full`}>
        {type === "market" ? (closed ? `Queue ${side} for market open` : `${side === "buy" ? "Buy" : "Sell"} ${symbol}`) : `Place ${type} ${side}`}
      </Submit>
      <FormMessage state={state} />
      <p className="text-xs leading-relaxed text-faint">
        {type === "market" ? "Market orders fill at the server's latest price." : type === "limit" ? "Fills when the price reaches your limit or better." : "Triggers when the price crosses your stop."}{" "}
        {closed ? "Estimates use the last close; the actual fill is the next opening price." : ""}
      </p>
    </form>
  );
}
