"use client";

import { useEffect, useMemo, useState } from "react";
import { useLiveQuotes } from "@/lib/live";
import type { LiveQuote } from "@/lib/liveTypes";
import { QuoteTable, type QuoteRow } from "./QuoteTable";

type Row = QuoteRow & { market: string; sector: string; type: string };

export function Screener({ rows, initial, markets }: { rows: Row[]; initial: Record<string, LiveQuote>; markets: { id: string; label: string }[] }) {
  const [shown, setShown] = useState(40);
  const quotes = useLiveQuotes(rows.map((r) => r.symbol), initial);
  const [market, setMarket] = useState("all");
  const [sector, setSector] = useState("all");
  const [move, setMove] = useState("all");
  const [q, setQ] = useState("");
  const sectors = useMemo(() => [...new Set(rows.map((r) => r.sector))].sort(), [rows]);
  const [found, setFound] = useState<QuoteRow[]>([]);
  const [searching, setSearching] = useState(false);

  // Anything beyond the curated list comes from global symbol search (cached at the edge).
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setFound([]);
      return;
    }
    const ctrl = new AbortController();
    const id = setTimeout(() => {
      setSearching(true);
      fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : []))
        .then((d: { symbol: string; name: string; exchange: string; type: string }[]) => {
          const known = new Set(rows.map((r) => r.symbol));
          setFound(d.filter((x) => !known.has(x.symbol)).map((x) => ({ symbol: x.symbol, name: x.name, sub: [x.exchange, x.type === "EQUITY" ? "" : x.type].filter(Boolean).join(" · ") })));
        })
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 250);
    return () => {
      clearTimeout(id);
      ctrl.abort();
    };
  }, [q, rows]);

  const filtered = rows.filter((r) => {
    if (market !== "all" && r.market !== market) return false;
    if (sector !== "all" && r.sector !== sector) return false;
    if (q && !`${r.symbol} ${r.name}`.toLowerCase().includes(q.toLowerCase())) return false;
    const cp = quotes.get(r.symbol)?.cp ?? 0;
    if (move === "up" && cp <= 0) return false;
    if (move === "down" && cp >= 0) return false;
    if (move === "big" && Math.abs(cp) < 2) return false;
    return true;
  });

  return (
    <div className="space-y-3">
      <div className="card card-pad grid grid-cols-2 gap-2 md:grid-cols-4">
        <label className="text-xs text-muted">Search any company<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Zomato, Tata Motors, Ferrari" className="input mt-1 h-10 text-sm" /></label>
        <label className="text-xs text-muted">Market
          <select value={market} onChange={(e) => setMarket(e.target.value)} className="select mt-1 h-10 text-sm">
            <option value="all">All markets</option>
            {markets.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Sector
          <select value={sector} onChange={(e) => setSector(e.target.value)} className="select mt-1 h-10 text-sm">
            <option value="all">All sectors</option>
            {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Today
          <select value={move} onChange={(e) => setMove(e.target.value)} className="select mt-1 h-10 text-sm">
            <option value="all">Any move</option>
            <option value="up">Gainers</option>
            <option value="down">Losers</option>
            <option value="big">Moved 2%+</option>
          </select>
        </label>
      </div>
      {q.trim().length >= 2 && (
        <section aria-live="polite" className="space-y-2">
          <h2 className="text-sm font-semibold">{searching ? "Searching all markets…" : found.length ? `More results for “${q.trim()}” across all exchanges` : "No other listings found"}</h2>
          {found.length > 0 && <QuoteTable rows={found} />}
        </section>
      )}
      <p className="text-xs text-muted" aria-live="polite">{filtered.length} of {rows.length} featured instruments{q.trim() ? " match" : ""}</p>
      <QuoteTable forecast rows={filtered.slice(0, shown)} initial={initial} empty="No instruments match these filters." />
      {filtered.length > shown && (
        <div className="flex justify-center">
          <button type="button" onClick={() => setShown((n) => n + 50)} className="btn-ghost">Show {Math.min(50, filtered.length - shown)} more ({filtered.length - shown} left)</button>
        </div>
      )}
    </div>
  );
}
