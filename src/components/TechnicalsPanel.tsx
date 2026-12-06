"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { explainSignal, type Technicals, type TechRow } from "@/lib/technicals";
import { formatNumber } from "@/lib/money";

const TONE = { buy: "text-gain bg-gain/10", sell: "text-loss bg-loss/10", neutral: "text-muted bg-surface-2" } as const;

function Row({ row, price, open, onToggle }: { row: TechRow; price: number; open: boolean; onToggle: () => void }) {
  const ex = explainSignal(row, price);
  return (
    <li>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-surface-2">
        <ChevronDown className={`size-3.5 shrink-0 text-faint transition-transform ${open ? "rotate-180" : "-rotate-90"}`} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-muted">{row.name}</span>
        <span className="num text-xs">{formatNumber(row.value, 2)}</span>
        <span className={`w-16 rounded-md px-2 py-0.5 text-center text-[11px] font-semibold capitalize ${TONE[row.vote]}`}>{row.vote}</span>
      </button>
      {open && (
        <div className="mx-2 mb-2 space-y-1.5 rounded-lg bg-surface-2/60 p-3 text-xs leading-relaxed text-muted">
          <p><span className="font-semibold text-ink">What it is: </span>{ex.what}</p>
          <p><span className="font-semibold text-ink">Why {row.vote}: </span>{ex.why}</p>
        </div>
      )}
    </li>
  );
}

/** Technical gauge with an overview and a scrollable list where every signal explains itself. */
export function TechnicalsPanel({ tech, price }: { tech: Technicals | null; price: number }) {
  const [tab, setTab] = useState<"overview" | "all">("overview");
  const [openRow, setOpenRow] = useState<string | null>(null);
  if (!tech) return <p className="text-sm text-muted">Not enough history yet.</p>;

  const total = tech.counts.buy + tech.counts.sell + tech.counts.neutral;
  const lean = (rows: TechRow[]) => {
    const b = rows.filter((r) => r.vote === "buy").length;
    const s = rows.filter((r) => r.vote === "sell").length;
    return { b, s, text: b > s ? "lean Buy" : s > b ? "lean Sell" : "are split" };
  };
  const ma = lean(tech.movingAverages);
  const osc = lean(tech.oscillators);
  const tone = tech.score > 0.1 ? "text-gain" : tech.score < -0.1 ? "text-loss" : "text-muted";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="inline-flex self-start rounded-lg bg-surface-2/70 p-0.5" role="tablist">
        {([["overview", "Overview"], ["all", `All signals (${total})`]] as const).map(([id, label]) => (
          <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(id)} className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold ${tab === id ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>{label}</button>
        ))}
      </div>

      {tab === "overview" ? (
        <div className="mt-4 space-y-4">
          <div>
            <p className={`text-3xl font-semibold tracking-tight ${tone}`}>{tech.rating}</p>
            <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
              <span className="bg-loss" style={{ flex: tech.counts.sell }} />
              <span className="bg-surface-3" style={{ flex: tech.counts.neutral }} />
              <span className="bg-gain" style={{ flex: tech.counts.buy }} />
            </div>
            <div className="num mt-2 flex justify-between text-xs">
              <span className="text-loss">Sell {tech.counts.sell}</span>
              <span className="text-muted">Neutral {tech.counts.neutral}</span>
              <span className="text-gain">Buy {tech.counts.buy}</span>
            </div>
          </div>
          <div className="space-y-2 rounded-xl bg-surface-2/50 p-3 text-xs leading-relaxed text-muted">
            <p><span className="font-semibold text-ink">Moving averages</span> {ma.text} ({ma.b} buy, {ma.s} sell): they compare the price with its average over 10 to 200 days.</p>
            <p><span className="font-semibold text-ink">Oscillators</span> {osc.text} ({osc.b} buy, {osc.s} sell): they measure momentum and whether the price looks stretched.</p>
            <p>Each indicator votes Buy, Sell or Neutral. The votes are averaged into the rating: above +0.5 is Strong buy, above +0.1 Buy, below -0.1 Sell, below -0.5 Strong sell. It describes recent price behaviour; it does not predict the future.</p>
          </div>
          <button type="button" onClick={() => setTab("all")} className="cursor-pointer text-sm font-medium text-brand hover:underline">See every signal and why it votes that way</button>
        </div>
      ) : (
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1" style={{ maxHeight: "21rem" }}>
          <p className="px-2 pb-1 text-[11px] text-faint">Tap a signal to see what it measures and why it says buy, sell or neutral.</p>
          <p className="label px-2 pb-1 pt-2">Oscillators</p>
          <ul>{tech.oscillators.map((r) => <Row key={r.name} row={r} price={price} open={openRow === r.name} onToggle={() => setOpenRow(openRow === r.name ? null : r.name)} />)}</ul>
          <p className="label px-2 pb-1 pt-3">Moving averages</p>
          <ul>{tech.movingAverages.map((r) => <Row key={r.name} row={r} price={price} open={openRow === r.name} onToggle={() => setOpenRow(openRow === r.name ? null : r.name)} />)}</ul>
        </div>
      )}
    </div>
  );
}
