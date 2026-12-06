"use client";

import { useEffect, useRef } from "react";
import { AreaSeries, ColorType, createChart, type UTCTimestamp } from "lightweight-charts";
import { formatMoney } from "@/lib/money";

/** Account value over time, in the account currency. */
export function EquityChart({ points, currency, height = 260 }: { points: { time: number; value: number }[]; currency: string; height?: number | "fill" }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current || points.length < 2) return;
    const up = points[points.length - 1].value >= points[0].value;
    const chart = createChart(ref.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#94a3b8", fontFamily: "var(--font-sans)", fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(148,163,184,0.06)" } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false },
      localization: { priceFormatter: (v: number) => formatMoney(Math.round(v * 100), currency) },
      handleScroll: false,
      handleScale: false,
    });
    const s = chart.addSeries(AreaSeries, {
      lineColor: up ? "#22c55e" : "#f43f5e",
      topColor: up ? "rgba(34,197,94,0.25)" : "rgba(244,63,94,0.25)",
      bottomColor: "rgba(0,0,0,0)",
      lineWidth: 2,
      priceLineVisible: false,
    });
    s.setData(points.map((p) => ({ time: p.time as UTCTimestamp, value: p.value / 100 })));
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [points, currency]);
  if (points.length < 2) return <div className="grid h-full min-h-28 place-items-center rounded-xl border border-dashed border-line-strong px-4 text-center text-sm text-muted">Your account value will chart here after your first full day.</div>;
  return <div ref={ref} style={{ height: height === "fill" ? "100%" : height }} role="img" aria-label="Account value over time" />;
}
