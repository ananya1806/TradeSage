"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { LiveQuote } from "./liveTypes";
import { YahooStream, type StreamTick } from "./yahooStream";

/**
 * One price feed per browser tab, shared by every price on the page.
 * - Push: Yahoo's free streaming feed, straight from the browser (no server cost), when available.
 * - Pull: /api/quotes (CDN-cached), every 5s while a market is open (30s while the stream is
 *   healthy, since it then only refreshes market state and drives order matching), 60s when closed.
 * - Everything stops while the tab is hidden, and after 20 minutes without user activity.
 */
const FAST_MS = Number(process.env.NEXT_PUBLIC_LIVE_POLL_MS) || 5_000;
const STREAMING_MS = 30_000;
const SLOW_MS = 60_000;
const IDLE_MS = 20 * 60_000;
const CHUNK = 40;

const quotes = new Map<string, LiveQuote>();
const refs = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastActivity = Date.now();
let status: "live" | "paused" | "idle" = "idle";
let started = false;
/** Set when a component starts watching a symbol we have no price for: fetch right away, once. */
let wantImmediate = false;
let stream: YahooStream | null = null;
/** Consecutive failed polls, for exponential backoff (never hammer a struggling server). */
let failures = 0;

function emit() {
  version++;
  for (const l of listeners) l();
}

export function seedQuotes(initial: Record<string, LiveQuote> | LiveQuote[] | undefined) {
  if (!initial) return;
  const list = Array.isArray(initial) ? initial : Object.values(initial);
  let changed = false;
  for (const q of list) {
    const cur = quotes.get(q.s);
    // Only strictly newer data wins. Replacing on equal timestamps let two widgets with slightly
    // different server prices overwrite each other forever (an infinite render loop).
    if (!cur || cur.t < q.t) {
      quotes.set(q.s, q);
      changed = true;
    }
  }
  if (changed) emit();
}

function onTick(t: StreamTick) {
  const cur = quotes.get(t.id);
  if (!cur || cur.src !== "live" || t.price == null) return;
  // London (GBp), Johannesburg (ZAc) and Tel Aviv (ILA) stream in minor units.
  const div = cur.p > 0 && t.price > cur.p * 50 ? 100 : 1;
  const p = t.price / div;
  const pc = t.previousClose ? t.previousClose / div : cur.pc;
  seedQuotes([
    {
      ...cur,
      p,
      pc,
      cp: pc ? ((p - pc) / pc) * 100 : cur.cp,
      t: Math.max(t.time ?? Date.now(), cur.t + 1),
      h: t.dayHigh ? t.dayHigh / div : cur.h != null ? Math.max(cur.h, p) : p,
      l: t.dayLow ? t.dayLow / div : cur.l != null ? Math.min(cur.l, p) : p,
      v: t.dayVolume ?? cur.v,
      st: t.marketHours === 1 ? "open" : cur.st,
    },
  ]);
}

function syncStream() {
  if (typeof window === "undefined") return;
  const liveSymbols = [...refs.keys()].filter((s) => quotes.get(s)?.src === "live");
  if (!liveSymbols.length && !stream) return;
  stream ??= new YahooStream(onTick);
  stream.setSymbols(liveSymbols);
}

async function poll() {
  timer = null;
  const symbols = [...refs.keys()].sort();
  if (!symbols.length) return;
  if (document.hidden) return; // resumes on visibilitychange
  if (Date.now() - lastActivity > IDLE_MS) {
    status = "paused";
    stream?.pause();
    emit();
    return;
  }
  status = "live";
  let ok = true;
  try {
    for (let i = 0; i < symbols.length; i += CHUNK) {
      const res = await fetch(`/api/quotes?s=${encodeURIComponent(symbols.slice(i, i + CHUNK).join(","))}`);
      if (res.ok) seedQuotes((await res.json()) as Record<string, LiveQuote>);
      else ok = false;
    }
  } catch {
    ok = false; // keep last known prices
  }
  failures = ok ? 0 : Math.min(failures + 1, 6);
  syncStream();
  schedule();
}

function schedule() {
  if (timer || typeof window === "undefined") return;
  const symbols = [...refs.keys()];
  const anyOpen = symbols.some((s) => quotes.get(s)?.st === "open");
  let delay = anyOpen ? (stream?.healthy ? STREAMING_MS : FAST_MS) : SLOW_MS;
  if (failures > 0) delay = Math.min(SLOW_MS, FAST_MS * 2 ** failures);
  else if (wantImmediate) delay = 60;
  wantImmediate = false;
  timer = setTimeout(poll, delay);
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  const touch = () => {
    const wasPaused = status === "paused";
    lastActivity = Date.now();
    if (wasPaused) {
      status = "live";
      stream?.resume();
      emit();
      if (timer) clearTimeout(timer);
      timer = null;
      void poll();
    }
  };
  for (const ev of ["pointerdown", "keydown", "scroll", "pointermove"]) window.addEventListener(ev, touch, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stream?.pause();
    else stream?.resume();
    if (!document.hidden) {
      if (timer) clearTimeout(timer);
      timer = null;
      void poll();
    }
  });
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function retain(symbols: string[]) {
  start();
  for (const s of symbols) refs.set(s, (refs.get(s) ?? 0) + 1);
  if (symbols.some((s) => !quotes.has(s))) {
    wantImmediate = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }
  schedule();
  syncStream();
  return () => {
    for (const s of symbols) {
      const n = (refs.get(s) ?? 1) - 1;
      if (n <= 0) refs.delete(s);
      else refs.set(s, n);
    }
    syncStream();
  };
}

/** Subscribe to live quotes. `initial` (from the server render) is shown until the first poll. */
export function useLiveQuotes(symbols: string[], initial?: Record<string, LiveQuote> | LiveQuote[]): Map<string, LiveQuote> {
  const key = symbols.join(",");
  // Until mounted, render exactly what the server rendered: another component may already have
  // fetched a newer price, and using it during hydration would mismatch the server HTML.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Keyed on content, not identity: callers often pass a fresh array on every render.
  const list = initial ? (Array.isArray(initial) ? initial : Object.values(initial)) : [];
  const seedKey = list.map((q) => `${q.s}|${q.t}|${q.p}`).join(";");
  const initialRef = useRef(initial);
  initialRef.current = initial;
  useEffect(() => seedQuotes(initialRef.current), [seedKey]);
  useEffect(() => retain(key ? key.split(",") : []), [key]);
  // Re-render only when one of *these* symbols changes, not on every tick anywhere on the page.
  useSyncExternalStore(
    subscribe,
    () => symbols.map((s) => { const q = quotes.get(s); return q ? `${q.p}|${q.t}|${q.st}` : ""; }).join(";"),
    () => "",
  );
  const out = new Map<string, LiveQuote>();
  for (const s of symbols) {
    const q = (mounted ? quotes.get(s) : undefined) ?? list.find((f) => f.s === s);
    if (q) out.set(s, q);
  }
  return out;
}

export function useLiveQuote(symbol: string, initial?: LiveQuote): LiveQuote | undefined {
  return useLiveQuotes([symbol], initial ? [initial] : undefined).get(symbol);
}

/** What is feeding prices right now, for the status badge. */
export function useFeedInfo(): { streaming: boolean; simulated: boolean; pollSeconds: number } {
  useSyncExternalStore(subscribe, () => version, () => 0);
  // Match the server HTML until mounted: other components may already have filled the store.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const symbols = mounted ? [...refs.keys()] : [];
  const simulated = symbols.length > 0 && symbols.every((s) => quotes.get(s)?.src === "simulated");
  const streaming = mounted && !!stream?.healthy;
  const anyOpen = symbols.some((s) => quotes.get(s)?.st === "open");
  return { streaming, simulated, pollSeconds: Math.round((anyOpen ? (streaming ? STREAMING_MS : FAST_MS) : SLOW_MS) / 1000) };
}

export function useLiveStatus(): "live" | "paused" | "idle" {
  useSyncExternalStore(subscribe, () => version, () => 0);
  return status;
}

export function resumeLive() {
  lastActivity = Date.now();
  if (timer) clearTimeout(timer);
  timer = null;
  void poll();
}
