"use client";

import { useState } from "react";
import { logoUrlFor } from "@/lib/market/logos";

const TINTS = ["bg-indigo-500/20 text-indigo-300", "bg-teal-500/20 text-teal-300", "bg-amber-500/20 text-amber-300", "bg-rose-500/20 text-rose-300", "bg-sky-500/20 text-sky-300", "bg-violet-500/20 text-violet-300"];

/** Company logo with a coloured letter badge as fallback (and for forex pairs, indices and unknown names). */
export function CompanyLogo({ symbol, name, domain, size = 32, className = "" }: { symbol: string; name?: string; domain?: string | null; size?: number; className?: string }) {
  const src = logoUrlFor(symbol, domain);
  const [failed, setFailed] = useState(false);
  const letters = (name ?? symbol).replace(/[^A-Za-z0-9 ]/g, "").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || symbol.slice(0, 1);
  const tint = TINTS[[...symbol].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length];
  const box = { width: size, height: size };
  if (!src || failed) {
    return (
      <span style={box} className={`inline-grid shrink-0 place-items-center rounded-lg text-[0.4em] font-semibold ${tint} ${className}`} aria-hidden>
        <span style={{ fontSize: Math.max(10, size * 0.36) }}>{letters}</span>
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src.url} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} style={box} className={`shrink-0 rounded-lg bg-white object-contain p-[3px] ${className}`} />
  );
}
