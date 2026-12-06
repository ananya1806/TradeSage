"use client";

import { useEffect, useRef, useState } from "react";
import type { ForecastResult, HorizonId } from "./forecast";

export type ForecastEntry = ForecastResult | { error: string };
export const isForecast = (e: ForecastEntry | undefined): e is ForecastResult => !!e && !("error" in e);

const DONE = new Map<string, ForecastEntry>();
const WAITING = new Map<string, Set<() => void>>();
const QUEUE = new Map<HorizonId, Set<string>>();
const INFLIGHT = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

const key = (s: string, h: HorizonId) => `${s}|${h}`;
const notify = (k: string) => WAITING.get(k)?.forEach((fn) => fn());

/** Batches every symbol asked for within 80 ms into a few small requests (max 12 symbols each). */
function flush() {
  timer = null;
  for (const [h, set] of QUEUE) {
    const list = [...set];
    set.clear();
    for (let i = 0; i < list.length; i += 12) {
      const chunk = list.slice(i, i + 12);
      chunk.forEach((s) => INFLIGHT.add(key(s, h)));
      fetch(`/api/forecast?h=${h}&s=${encodeURIComponent(chunk.join(","))}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((body: Record<string, ForecastEntry>) => {
          for (const s of chunk) {
            const k = key(s, h);
            DONE.set(k, body[s] ?? { error: "Forecast unavailable." });
            INFLIGHT.delete(k);
            notify(k);
          }
        })
        .catch(() => {
          for (const s of chunk) {
            const k = key(s, h);
            INFLIGHT.delete(k);
            DONE.set(k, { error: "Forecast unavailable right now." });
            notify(k);
            // Let a later request retry instead of caching the failure forever.
            setTimeout(() => DONE.delete(k), 30_000);
          }
        });
    }
  }
}

function request(symbol: string, h: HorizonId) {
  const k = key(symbol, h);
  if (DONE.has(k) || INFLIGHT.has(k)) return;
  if (!QUEUE.has(h)) QUEUE.set(h, new Set());
  QUEUE.get(h)!.add(symbol);
  if (!timer) timer = setTimeout(flush, 80);
}

/**
 * One symbol's forecast. Nothing is requested until `enabled` is true, so lists can pass
 * "this row is on screen" and only visible rows cost the server anything.
 */
export function useForecast(symbol: string, horizon: HorizonId, enabled = true): ForecastEntry | undefined {
  const k = key(symbol, horizon);
  const [, bump] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const fn = () => bump((n) => n + 1);
    if (!WAITING.has(k)) WAITING.set(k, new Set());
    WAITING.get(k)!.add(fn);
    request(symbol, horizon);
    return () => {
      WAITING.get(k)?.delete(fn);
    };
  }, [k, symbol, horizon, enabled]);
  return DONE.get(k);
}

/** True once the element has been on screen; stays true afterwards. */
export function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && (setSeen(true), io.disconnect()), { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen] as const;
}
