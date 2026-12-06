"use client";

import { useEffect, useState, type ReactNode } from "react";
import { PanelRightClose, PanelRightOpen } from "lucide-react";

/** Full-bleed chart workspace with a collapsible order ticket (side panel on desktop, drawer on mobile). */
export function ChartWorkspace({ header, chart, ticket }: { header: ReactNode; chart: ReactNode; ticket: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(window.localStorage.getItem("ts.chart.ticket") !== "0" && window.matchMedia("(min-width: 1280px)").matches);
    } catch {
      /* ignore */
    }
  }, []);
  // A right-click "Buy/Sell limit here" should reveal the ticket it filled.
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("ts:prefill-order", show);
    return () => window.removeEventListener("ts:prefill-order", show);
  }, []);
  const toggle = () => {
    setOpen(!open);
    try {
      window.localStorage.setItem("ts.chart.ticket", open ? "0" : "1");
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] top-[89px] z-20 flex bg-bg xl:bottom-0">
      <section className="flex min-w-0 flex-1 flex-col p-1.5 sm:p-2">
        <div className="mb-1.5 flex items-center gap-3 px-1">
          {header}
          <button type="button" onClick={toggle} aria-expanded={open} className="btn-ghost h-8 shrink-0 rounded-lg px-2.5 text-xs">
            {open ? <PanelRightClose className="size-4" aria-hidden /> : <PanelRightOpen className="size-4" aria-hidden />}
            <span className="hidden sm:inline">{open ? "Hide ticket" : "Trade"}</span>
          </button>
        </div>
        <div className="min-h-0 flex-1">{chart}</div>
      </section>
      {open && (
        <aside className="absolute inset-y-0 right-0 z-30 w-[min(360px,92vw)] overflow-y-auto border-l border-line bg-bg p-2 shadow-2xl shadow-black/60 xl:static xl:w-[340px] xl:shadow-none" aria-label="Order ticket">
          {ticket}
        </aside>
      )}
    </div>
  );
}
