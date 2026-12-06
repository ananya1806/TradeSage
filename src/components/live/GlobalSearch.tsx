"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { CompanyLogo } from "@/components/CompanyLogo";

type Result = { symbol: string; name: string; exchange: string; type: string };

/** Global symbol search across every market. Press "/" anywhere to focus it. */
export function GlobalSearch({ className = "" }: { className?: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [searched, setSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const term = q.trim();
    if (!term) {
      setResults([]);
      setSearched(false);
      return;
    }
    setSearched(false);
    const ctrl = new AbortController();
    const id = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : []))
        .then((d: Result[]) => {
          setResults(d);
          setActive(0);
          setSearched(true);
        })
        .catch(() => {});
    }, 180);
    return () => {
      clearTimeout(id);
      ctrl.abort();
    };
  }, [q]);

  const go = (symbol: string) => {
    setOpen(false);
    setQ("");
    router.push(`/stocks/${encodeURIComponent(symbol)}`);
  };

  return (
    <div className={`relative ${className}`}>
      <label className="relative block">
        <span className="sr-only">Search symbols</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === "Enter") {
              e.preventDefault();
              // Only real, listed instruments are opened: free text that matched nothing goes nowhere.
              if (results[active]) go(results[active].symbol);
            }
            if (e.key === "Escape") inputRef.current?.blur();
          }}
          placeholder="Search stocks, crypto, forex…"
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls="search-results"
          aria-autocomplete="list"
          className="h-9 w-full rounded-lg border border-line bg-surface-2/70 pl-9 pr-8 text-sm text-ink outline-none transition-colors placeholder:text-faint focus:border-brand/50"
        />
        <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-line px-1.5 text-[10px] text-faint sm:block">/</kbd>
      </label>
      {open && q.trim() && (
        <div className="fixed inset-x-3 top-14 z-50 sm:absolute sm:inset-x-auto sm:left-0 sm:top-11 sm:w-[34rem] sm:max-w-[calc(100vw-2rem)]">
          <ul id="search-results" role="listbox" className="max-h-[min(26rem,70dvh)] overflow-y-auto rounded-2xl border border-line-strong bg-surface p-1.5 shadow-2xl shadow-black/70">
            {results.length === 0 && (
              <li className="px-3 py-3 text-sm text-muted">{searched ? <>No listed company, ETF, crypto or forex pair matches <span className="font-semibold text-ink">“{q.trim()}”</span>. Check the spelling or try a ticker.</> : "Searching…"}</li>
            )}
            {results.map((r, i) => (
              <li key={r.symbol} role="option" aria-selected={i === active}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => go(r.symbol)} onMouseEnter={() => setActive(i)} className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left ${i === active ? "bg-surface-2" : ""}`}>
                  <CompanyLogo symbol={r.symbol} name={r.name} size={28} />
                  <span className="w-24 shrink-0 truncate text-sm font-semibold">{r.symbol}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{r.name}</span>
                    <span className="block truncate text-[11px] text-faint">{r.exchange}{r.exchange ? " · " : ""}{r.type === "EQUITY" ? "Stock" : r.type}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
