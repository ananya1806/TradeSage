"use client";

import { useEffect, useRef, useState } from "react";
import { useLiveQuote } from "@/lib/live";
import { dataDelayMinutes } from "@/lib/market/catalog";
import type { LiveQuote } from "@/lib/liveTypes";
import { formatPct, formatPrice, priceDecimals } from "@/lib/money";

export function useFlash(value: number | undefined) {
  const prev = useRef(value);
  const [flash, setFlash] = useState<"" | "flash-up" | "flash-down">("");
  useEffect(() => {
    if (value == null || prev.current == null || value === prev.current) {
      prev.current = value;
      return;
    }
    setFlash(value > prev.current ? "flash-up" : "flash-down");
    prev.current = value;
    const id = setTimeout(() => setFlash(""), 900);
    return () => clearTimeout(id);
  }, [value]);
  return flash;
}

/** A price that updates and flashes green/red on every tick. */
export function LivePrice({ symbol, initial, className = "", currency = true }: { symbol: string; initial?: LiveQuote; className?: string; currency?: boolean }) {
  const q = useLiveQuote(symbol, initial);
  const flash = useFlash(q?.p);
  if (!q) return <span className={`num text-faint ${className}`}>–</span>;
  return <span className={`num px-0.5 ${flash} ${className}`}>{formatPrice(q.p, currency ? q.cur : undefined)}</span>;
}

export function LiveChange({ symbol, initial, className = "", absolute = false }: { symbol: string; initial?: LiveQuote; className?: string; absolute?: boolean }) {
  const q = useLiveQuote(symbol, initial);
  if (!q) return <span className={`num text-faint ${className}`}>–</span>;
  const tone = q.cp > 0 ? "text-gain" : q.cp < 0 ? "text-loss" : "text-muted";
  return (
    <span className={`num ${tone} ${className}`}>
      {absolute && `${q.p - q.pc >= 0 ? "+" : "−"}${formatPrice(Math.abs(q.p - q.pc), undefined, priceDecimals(q.p))} `}
      {absolute ? `(${formatPct(q.cp)})` : formatPct(q.cp)}
    </span>
  );
}

export function MarketState({ symbol, initial }: { symbol: string; initial?: LiveQuote }) {
  const q = useLiveQuote(symbol, initial);
  // Times depend on the viewer's time zone, so they are drawn after hydration to match the server HTML.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!q) return null;
  const label = q.src === "simulated" ? "Simulated feed" : q.st === "open" ? "Market open" : q.st === "pre" ? "Pre-market" : q.st === "post" ? "After hours" : "Market closed";
  const delay = dataDelayMinutes(symbol);
  const color = q.src === "simulated" ? "bg-amber-300" : q.st === "open" ? "bg-gain" : q.st === "closed" ? "bg-faint" : "bg-amber-300";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span className={`size-1.5 rounded-full ${color}`} aria-hidden />
      {label}
      {mounted && q.st !== "open" && q.src === "live" && <span className="text-faint">· last {new Date(q.t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>}
      {q.src === "live" && q.st === "open" && delay > 0 && (
        <span className="rounded bg-amber-300/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300" title={`The free data feed for this exchange is delayed by about ${delay} minutes. Prices here are the delayed prices, the same ones other free sites show.`}>
          Delayed {delay} min
        </span>
      )}
      {mounted && q.src === "live" && <span className="num text-faint" title="Time of the last trade reported by the exchange">· as of {new Date(q.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>}
    </span>
  );
}

/** A number that briefly tints green or red when it changes. */
export function FlashValue({ value, children, className = "" }: { value: number; children: React.ReactNode; className?: string }) {
  const flash = useFlash(value);
  return <span className={`num px-0.5 ${flash} ${className}`}>{children}</span>;
}
