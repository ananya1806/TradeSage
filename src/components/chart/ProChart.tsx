"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type MouseEventParams,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { Bell, Camera, ChartCandlestick, Copy, Eraser, Expand, LineChart, Minus, Plus, RotateCcw, Ruler, Shrink, Sigma, TrendingDown, TrendingUp, X } from "lucide-react";
import { createAlertAction } from "@/actions/misc";
import type { Candle, RangeId, Timeframe } from "@/lib/market/types";
import { RANGES, RANGE_ORDER, TIMEFRAMES } from "@/lib/market/types";
import { INDICATORS, findIndicator, indicatorLabel, paramsForNewCopy, sanitizeParams, type Bars } from "@/lib/indicatorRegistry";
import { heikinAshi } from "@/lib/indicators";
import { runFormula } from "@/lib/formula";
import { useLiveQuote } from "@/lib/live";
import { futureTimes, type HorizonId } from "@/lib/forecast";
import { isForecast, useForecast } from "@/lib/forecastClient";
import type { LiveQuote } from "@/lib/liveTypes";
import { formatPrice, formatVolume, priceDecimals } from "@/lib/money";
import { IndicatorPanel, type CustomIndicator } from "./IndicatorPanel";

export type ChartType = "candles" | "hollow" | "bars" | "heikin" | "line" | "area" | "baseline";
type ActiveIndicator = { uid: string; id: string; params: Record<string, number> };
export type TradeMarker = { time: number; side: "buy" | "sell"; quantity: number; price: number };
export type PriceLine = { price: number; title: string; color: string };

type Props = {
  symbol: string;
  currency: string;
  initialTf?: Timeframe;
  /** How far back the chart may look. Defaults to one day: the chart never scrolls past it. */
  initialRange?: RangeId;
  initialCandles?: Candle[];
  initialQuote?: LiveQuote;
  /** Pixel height, or "fill" to take the parent's height. */
  height?: number | "fill";
  /** Minimal mode (no toolbar), for previews. */
  compact?: boolean;
  customIndicators?: CustomIndicator[];
  markers?: TradeMarker[];
  priceLines?: PriceLine[];
  fullChartHref?: string;
};

const UP = "#26a69a";
const DOWN = "#ef5350";
const TYPES: { id: ChartType; label: string }[] = [
  { id: "candles", label: "Candles" },
  { id: "hollow", label: "Hollow candles" },
  { id: "bars", label: "Bars" },
  { id: "heikin", label: "Heikin Ashi" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
  { id: "baseline", label: "Baseline" },
];
const STORE_KEY = "ts.chart.v2";

type Saved = { tf: Timeframe; range: RangeId; type: ChartType; indicators: ActiveIndicator[]; custom: string[]; log: boolean; volume: boolean };
const DEFAULTS: Saved = { tf: "5m", range: "1D", type: "candles", indicators: [{ uid: "d1", id: "ema", params: { length: 21 } }], custom: [], log: false, volume: true };

function loadSaved(): Saved {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return DEFAULTS;
    const v = JSON.parse(raw) as Partial<Saved>;
    return {
      // Period and interval are not remembered: every chart opens on today.
      tf: DEFAULTS.tf,
      range: DEFAULTS.range,
      type: TYPES.some((t) => t.id === v.type) ? (v.type as ChartType) : DEFAULTS.type,
      indicators: Array.isArray(v.indicators) ? v.indicators.filter((i) => findIndicator(i.id)).slice(0, 12) : DEFAULTS.indicators,
      custom: Array.isArray(v.custom) ? v.custom.slice(0, 12) : [],
      log: !!v.log,
      volume: v.volume !== false,
    };
  } catch {
    return DEFAULTS;
  }
}

function saveState(s: Saved) {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings just won't persist */
  }
}

function loadDrawings(symbol: string): number[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(`ts.draw.${symbol}`) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "number").slice(0, 30) : [];
  } catch {
    return [];
  }
}

function toBars(c: Candle[]): Bars {
  return { time: c.map((x) => x.time), open: c.map((x) => x.open), high: c.map((x) => x.high), low: c.map((x) => x.low), close: c.map((x) => x.close), volume: c.map((x) => x.volume) };
}

const t = (v: number) => v as UTCTimestamp;
const lineData = (time: number[], values: number[]) => values.map((v, i) => (Number.isFinite(v) ? { time: t(time[i]), value: v } : { time: t(time[i]) }));

const INTRADAY = new Set<Timeframe>(["1m", "5m", "15m", "1h"]);
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function dtf(key: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  let f = fmtCache.get(key);
  if (!f) fmtCache.set(key, (f = new Intl.DateTimeFormat(undefined, opts)));
  return f;
}
/** Axis ticks, in the viewer's time zone (the chart's own default is UTC, which shows the wrong clock time). */
function tickLabel(time: number, kind: number): string {
  const d = new Date(time * 1000);
  if (kind >= 3) return dtf("hm", { hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  if (kind === 2) return dtf("dm", { day: "numeric", month: "short" }).format(d);
  if (kind === 1) return dtf("m", { month: "short" }).format(d);
  return dtf("y", { year: "numeric" }).format(d);
}
/** Exact time of a bar. Seconds are only shown when the bar actually has them. */
function barTime(time: number, tf: Timeframe, withZone = false): string {
  const d = new Date(time * 1000);
  if (!INTRADAY.has(tf)) {
    return tf === "1M" ? dtf("my", { month: "short", year: "numeric" }).format(d) : dtf("dmy", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(d);
  }
  const secs = d.getSeconds() !== 0;
  const key = secs ? "dts" : "dt";
  const base = dtf(key, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", ...(secs ? { second: "2-digit" } : {}), hour12: false }).format(d);
  if (!withZone) return base;
  const zone = dtf("tz", { timeZoneName: "short" }).formatToParts(d).find((x) => x.type === "timeZoneName")?.value ?? "";
  return `${base} ${zone}`;
}

// Shared empty defaults: a fresh `[]` per render would re-run the series effect on every render,
// which sets state and loops forever (it froze the landing page and blocked navigation).
const NO_CUSTOM: CustomIndicator[] = [];
const NO_MARKERS: NonNullable<Props["markers"]> = [];
const NO_LINES: NonNullable<Props["priceLines"]> = [];

export function ProChart({ symbol, currency, initialTf, initialRange, initialCandles, initialQuote, height = 520, compact = false, customIndicators = NO_CUSTOM, markers = NO_MARKERS, priceLines = NO_LINES, fullChartHref }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const candlesRef = useRef<Candle[]>(initialCandles ?? []);
  const tfRef = useRef<Timeframe>(initialTf ?? "5m");

  const startRange = initialRange ?? DEFAULTS.range;
  const startTf = initialTf ?? RANGES[startRange].defaultTf;
  const [state, setState] = useState<Saved>(() => ({ ...DEFAULTS, tf: startTf, range: startRange }));
  const [hydrated, setHydrated] = useState(false);
  const [candles, setCandles] = useState<Candle[]>(initialCandles ?? []);
  const [loadedKey, setLoadedKey] = useState<string | null>(initialCandles ? `${startTf}|${startRange}` : null);
  const [notice, setNotice] = useState(false);
  const [loading, setLoading] = useState(!initialCandles);
  const [error, setError] = useState<string | null>(null);
  const [legend, setLegend] = useState<Candle | null>(null);
  const [panel, setPanel] = useState(false);
  const [typeMenu, setTypeMenu] = useState(false);
  const [compare, setCompare] = useState<string[]>([]);
  const [compareInput, setCompareInput] = useState("");
  const [compareData, setCompareData] = useState<Record<string, Candle[]>>({});
  const [drawMode, setDrawMode] = useState(false);
  const [drawings, setDrawings] = useState<number[]>([]);
  const [fullscreen, setFullscreen] = useState(false);
  const [formulaErrors, setFormulaErrors] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<{ x: number; y: number; price: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [fc, setFc] = useState<HorizonId | null>(null);
  const fcBarsRef = useRef(0);
  const fcEntry = useForecast(symbol, fc ?? "2w", fc !== null && !compact);

  const live = useLiveQuote(symbol, initialQuote);
  const tf = state.tf;
  const range = state.range;
  const update = useCallback((patch: Partial<Saved>) => setState((s) => ({ ...s, ...patch })), []);

  // Restore per-viewer chart settings after hydration (never during SSR).
  useEffect(() => {
    if (compact) {
      setHydrated(true);
      return;
    }
    const saved = loadSaved();
    setState({ ...saved, tf: startTf, range: startRange });
    setDrawings(loadDrawings(symbol));
    setHydrated(true);
  }, [compact, startTf, startRange, symbol]);

  useEffect(() => {
    if (hydrated && !compact) saveState(state);
  }, [state, hydrated, compact]);

  // Create the chart once.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const chart = createChart(host, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#94a3b8", fontFamily: "var(--font-sans)", fontSize: 11 },
      grid: { vertLines: { color: "rgba(148,163,184,0.06)" }, horzLines: { color: "rgba(148,163,184,0.06)" } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "rgba(148,163,184,0.4)", labelBackgroundColor: "#1e293b" }, horzLine: { color: "rgba(148,163,184,0.4)", labelBackgroundColor: "#1e293b" } },
      rightPriceScale: { borderColor: "rgba(148,163,184,0.15)" },
      timeScale: {
        borderColor: "rgba(148,163,184,0.15)",
        rightOffset: 6,
        barSpacing: 8,
        // The data window is the chart: it can't be dragged or zoomed out past what was selected.
        fixLeftEdge: !compact,
        fixRightEdge: !compact,
        tickMarkFormatter: (time: Time, kind: number) => tickLabel(time as number, kind),
      },
      localization: { timeFormatter: (time: Time) => barTime(time as number, tfRef.current) },
      handleScroll: compact ? false : { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: compact ? false : { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: { time: true, price: true } },
    });
    chartRef.current = chart;
    // Only re-render when the hovered bar changes, at most once per animation frame.
    let lastTime: number | null = null;
    let frame = 0;
    const onMove = (p: MouseEventParams) => {
      const time = p.time && mainRef.current ? (p.time as number) : null;
      if (time === lastTime) return;
      lastTime = time;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (time == null) return setLegend(null);
        const list = candlesRef.current;
        let lo = 0;
        let hi = list.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (list[mid].time < time) lo = mid + 1;
          else hi = mid;
        }
        setLegend(list[lo]?.time === time ? list[lo] : null);
      });
    };
    chart.subscribeCrosshairMove(onMove);
    return () => {
      cancelAnimationFrame(frame);
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      chartRef.current = null;
      mainRef.current = null;
      volRef.current = null;
      markersRef.current = null;
    };
  }, [compact]);

  // Load candles for the symbol and timeframe.
  useEffect(() => {
    if (!hydrated) return;
    const key = `${tf}|${range}`;
    if (loadedKey === key && candlesRef.current.length && candlesRef.current === candles) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/candles?s=${encodeURIComponent(symbol)}&tf=${tf}&range=${range}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load failed"))))
      .then((d: { candles: Candle[] }) => {
        if (cancelled) return;
        candlesRef.current = d.candles;
        setCandles(d.candles);
        tfRef.current = tf;
        setLoadedKey(key);
      })
      .catch(() => !cancelled && setError("Could not load chart data. Retrying when you change the timeframe."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, tf, range, hydrated]);

  // Load comparison symbols.
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      compare.map(async (s) => {
        const r = await fetch(`/api/candles?s=${encodeURIComponent(s)}&tf=${tf}&range=${range}`);
        return [s, r.ok ? ((await r.json()) as { candles: Candle[] }).candles : []] as const;
      }),
    ).then((entries) => !cancelled && setCompareData(Object.fromEntries(entries)));
    return () => {
      cancelled = true;
    };
  }, [compare, tf, range]);

  const enabledCustom = useMemo(() => customIndicators.filter((c) => state.custom.includes(c.id)), [customIndicators, state.custom]);

  // (Re)build every series whenever data or the configuration changes.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !candles.length) return;
    for (const s of [...chart.panes()].flatMap((p) => p.getSeries())) chart.removeSeries(s);
    for (let i = chart.panes().length - 1; i > 0; i--) chart.removePane(i);
    markersRef.current = null;

    const bars = toBars(candles);
    const dec = priceDecimals(candles[candles.length - 1].close);
    const priceFormat = { type: "price" as const, precision: dec, minMove: 1 / 10 ** dec };
    const type = state.type;
    let main: ISeriesApi<SeriesType>;
    if (type === "line") {
      main = chart.addSeries(LineSeries, { color: "#5eead4", lineWidth: 2, priceFormat });
      main.setData(candles.map((c) => ({ time: t(c.time), value: c.close })));
    } else if (type === "area") {
      main = chart.addSeries(AreaSeries, { lineColor: "#5eead4", topColor: "rgba(94,234,212,0.28)", bottomColor: "rgba(94,234,212,0)", lineWidth: 2, priceFormat });
      main.setData(candles.map((c) => ({ time: t(c.time), value: c.close })));
    } else if (type === "baseline") {
      main = chart.addSeries(BaselineSeries, { baseValue: { type: "price", price: candles[0].close }, topLineColor: UP, bottomLineColor: DOWN, topFillColor1: "rgba(38,166,154,0.25)", bottomFillColor2: "rgba(239,83,80,0.25)", priceFormat });
      main.setData(candles.map((c) => ({ time: t(c.time), value: c.close })));
    } else if (type === "bars") {
      main = chart.addSeries(BarSeries, { upColor: UP, downColor: DOWN, thinBars: false, priceFormat });
      main.setData(candles.map((c) => ({ time: t(c.time), open: c.open, high: c.high, low: c.low, close: c.close })));
    } else {
      const hollow = type === "hollow";
      main = chart.addSeries(CandlestickSeries, {
        upColor: hollow ? "rgba(0,0,0,0)" : UP,
        downColor: DOWN,
        borderVisible: hollow,
        borderUpColor: UP,
        borderDownColor: DOWN,
        wickUpColor: UP,
        wickDownColor: DOWN,
        priceFormat,
      });
      const src = type === "heikin" ? heikinAshi(candles) : candles;
      main.setData(src.map((c) => ({ time: t(c.time), open: c.open, high: c.high, low: c.low, close: c.close })));
    }
    mainRef.current = main;

    if (state.volume && !compact) {
      const vol = chart.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      vol.setData(candles.map((c) => ({ time: t(c.time), value: c.volume, color: c.close >= c.open ? "rgba(38,166,154,0.4)" : "rgba(239,83,80,0.4)" })));
      volRef.current = vol;
    } else {
      volRef.current = null;
    }

    chart.priceScale("right").applyOptions({
      mode: compare.length ? PriceScaleMode.Percentage : state.log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });

    // Built-in indicators.
    let pane = 1;
    const quiet = { lineWidth: 1 as const, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
    for (const active of state.indicators) {
      const def = findIndicator(active.id);
      if (!def) continue;
      const out = def.compute(bars, sanitizeParams(def, active.params));
      const target = def.placement === "overlay" ? 0 : pane++;
      let first: ISeriesApi<SeriesType> | null = null;
      for (const o of def.outputs) {
        const values = out[o.key];
        if (!values) continue;
        if (o.kind === "histogram") {
          const s = chart.addSeries(HistogramSeries, { ...quiet, color: o.color }, target);
          s.setData(values.map((v, i) => (Number.isFinite(v) ? { time: t(bars.time[i]), value: v, color: v >= 0 ? "rgba(38,166,154,0.6)" : "rgba(239,83,80,0.6)" } : { time: t(bars.time[i]) })));
          first ??= s;
        } else {
          const s = chart.addSeries(LineSeries, { ...quiet, color: o.color, lastValueVisible: target > 0 }, target);
          s.setData(lineData(bars.time, values));
          first ??= s;
        }
      }
      if (first && def.levels) for (const lv of def.levels) first.createPriceLine({ price: lv, color: "rgba(148,163,184,0.35)", lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: "" });
    }

    // Custom formula indicators.
    const errs: Record<string, string> = {};
    for (const ci of enabledCustom) {
      try {
        const plots = runFormula(ci.formula, bars);
        const target = ci.placement === "overlay" ? 0 : pane++;
        plots.forEach((p, i) => {
          const s = chart.addSeries(LineSeries, { ...quiet, color: i === 0 ? ci.color : ["#f59e0b", "#a78bfa", "#f472b6", "#60a5fa"][i % 4], lastValueVisible: target > 0, title: p.label }, target);
          s.setData(lineData(bars.time, p.values));
        });
      } catch (e) {
        errs[ci.id] = e instanceof Error ? e.message : "Formula error";
      }
    }
    // Keep the same object when nothing changed, so this never triggers a re-render by itself.
    setFormulaErrors((prev) => (JSON.stringify(prev) === JSON.stringify(errs) ? prev : errs));

    // Comparison symbols (percentage scale).
    ["#f59e0b", "#a78bfa", "#f472b6"].forEach((color, i) => {
      const s = compare[i];
      const data = s ? compareData[s] : undefined;
      if (!data?.length) return;
      const series = chart.addSeries(LineSeries, { color, lineWidth: 2, priceLineVisible: false, title: s });
      series.setData(data.map((c) => ({ time: t(c.time), value: c.close })));
    });

    const panes = chart.panes();
    panes.forEach((p, i) => p.setStretchFactor(i === 0 ? 3 : 1));

    // Executions as markers, and price lines for position and orders.
    if (markers.length) {
      const times = bars.time;
      const marks = markers
        .map((m) => {
          let lo = 0;
          let hi = times.length - 1;
          if (m.time < times[0]) return null;
          while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (times[mid] <= m.time) lo = mid;
            else hi = mid - 1;
          }
          return {
            time: t(times[lo]),
            position: m.side === "buy" ? ("belowBar" as const) : ("aboveBar" as const),
            shape: m.side === "buy" ? ("arrowUp" as const) : ("arrowDown" as const),
            color: m.side === "buy" ? UP : DOWN,
            text: `${m.side === "buy" ? "B" : "S"} ${m.quantity}`,
          };
        })
        .filter((m): m is NonNullable<typeof m> => !!m)
        .sort((a, b) => (a.time as number) - (b.time as number));
      markersRef.current = createSeriesMarkers(main, marks);
    }
    for (const pl of priceLines) main.createPriceLine({ price: pl.price, color: pl.color, lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: true, title: pl.title });
    for (const d of drawings) main.createPriceLine({ price: d, color: "#fbbf24", lineStyle: LineStyle.Solid, lineWidth: 1, axisLabelVisible: true, title: "" });
  }, [candles, state.type, state.indicators, state.volume, state.log, enabledCustom, compare, compareData, markers, priceLines, drawings, compact]);

  // Forecast overlay: median path plus the 50% and 80% bands, drawn into the days after the last bar.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || compact) return;
    fcBarsRef.current = fc && isForecast(fcEntry) ? fcEntry.bars : 0;
    chart.timeScale().applyOptions({ fixRightEdge: !fc });
    if (!fc || tf !== "1D" || !candles.length || !isForecast(fcEntry)) return;
    const f = fcEntry;
    const last = candles[candles.length - 1];
    // Path times start at the forecast's last bar; skip if the chart's data has moved on a day or more.
    const times = futureTimes(f.asOf, f.bars, symbol.includes("-USD") ? "crypto" : "equity");
    const line = (color: string, width: 1 | 2, style: LineStyle, pick: (p: (typeof f.path)[number]) => number, title = "") => {
      const sr = chart.addSeries(LineSeries, { color, lineWidth: width, lineStyle: style, priceLineVisible: false, lastValueVisible: !!title, crosshairMarkerVisible: false, title });
      sr.setData(f.path.map((p, i) => ({ time: t(times[i]), value: pick(p) })).filter((d) => (d.time as number) >= last.time - 86_400 * 7));
    };
    line("rgba(94,234,212,0.35)", 1, LineStyle.Dotted, (p) => p.hi80);
    line("rgba(94,234,212,0.35)", 1, LineStyle.Dotted, (p) => p.lo80);
    line("rgba(94,234,212,0.6)", 1, LineStyle.Dashed, (p) => p.hi50);
    line("rgba(94,234,212,0.6)", 1, LineStyle.Dashed, (p) => p.lo50);
    line("#5eead4", 2, LineStyle.Dashed, (p) => p.median, "Forecast");
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, candles.length - 120), to: candles.length + f.bars + 4 });
  }, [fc, fcEntry, candles, tf, compact, symbol, state.type, state.indicators, state.volume, state.log, enabledCustom, compare, compareData, markers, priceLines, drawings]);

  // Fit content when a new dataset arrives.
  useEffect(() => {
    if (!candles.length || !chartRef.current) return;
    const ts = chartRef.current.timeScale();
    // Charts with a toolbar show the whole selected period; the hero preview shows the latest bars.
    const visible = compact ? Math.min(candles.length, 140) : candles.length;
    ts.applyOptions({ timeVisible: INTRADAY.has(tf), secondsVisible: false });
    ts.setVisibleLogicalRange({ from: candles.length - visible, to: candles.length + (compact ? 4 : 5) + fcBarsRef.current });
    setNotice(false);
  }, [candles, tf, compact]);

  // Live updates: move the last bar (or open a new one) as quotes arrive.
  useEffect(() => {
    if (!live || !mainRef.current || !candlesRef.current.length || state.type === "heikin") return;
    const list = candlesRef.current;
    const last = list[list.length - 1];
    const step = TIMEFRAMES[tf].seconds;
    const nowSec = Math.floor(live.t / 1000);
    if (Math.abs(live.p - last.close) < 1e-12 && nowSec < last.time + step) return;
    let bar: Candle;
    if (nowSec >= last.time + step && live.st === "open" && (tf === "1m" || tf === "5m" || tf === "15m" || tf === "1h")) {
      bar = { time: last.time + Math.floor((nowSec - last.time) / step) * step, open: live.p, high: live.p, low: live.p, close: live.p, volume: 0 };
      list.push(bar);
    } else {
      bar = { ...last, close: live.p, high: Math.max(last.high, live.p), low: Math.min(last.low, live.p) };
      list[list.length - 1] = bar;
    }
    const isOhlc = state.type === "candles" || state.type === "hollow" || state.type === "bars";
    mainRef.current.update(isOhlc ? { time: t(bar.time), open: bar.open, high: bar.high, low: bar.low, close: bar.close } : { time: t(bar.time), value: bar.close });
  }, [live, tf, state.type]);

  // Click-to-draw horizontal lines.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !drawMode) return;
    const onClick = (p: MouseEventParams) => {
      if (!p.point || !mainRef.current) return;
      const price = mainRef.current.coordinateToPrice(p.point.y);
      if (price == null) return;
      addDrawing(Number(price));
      setDrawMode(false);
    };
    chart.subscribeClick(onClick);
    return () => chart.unsubscribeClick(onClick);
  }, [drawMode, drawings, symbol]);

  useEffect(() => {
    const onFs = () => setFullscreen(document.fullscreenElement === wrapRef.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // The selected period is the limit of the chart. When someone drags or zooms against that limit,
  // say so and offer the longer periods instead of silently stopping.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || compact || range === "ALL") return;
    let startX: number | null = null;
    let frame = 0;
    const check = (olderIntent: boolean) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const vr = chartRef.current?.timeScale().getVisibleLogicalRange();
        if (olderIntent && vr && vr.from <= 0.5) setNotice(true);
      });
    };
    const onWheel = (e: WheelEvent) => check(e.deltaX < 0 || (e.deltaY > 0 && e.deltaX === 0));
    const onDown = (e: PointerEvent) => {
      startX = e.clientX;
    };
    const onMove = (e: PointerEvent) => {
      if (startX == null || !(e.buttons & 1)) return;
      if (e.clientX - startX > 12) check(true);
    };
    const onUp = () => {
      startX = null;
    };
    host.addEventListener("wheel", onWheel, { passive: true });
    host.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      cancelAnimationFrame(frame);
      host.removeEventListener("wheel", onWheel);
      host.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [range, compact]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(false), 9000);
    return () => window.clearTimeout(id);
  }, [notice]);

  // "Show forecast on chart" buttons elsewhere on the page ask for the overlay by event.
  useEffect(() => {
    if (compact) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ symbol: string; horizon: HorizonId; on: boolean }>).detail;
      if (!d || d.symbol !== symbol) return;
      setFc(d.on ? d.horizon : null);
    };
    window.addEventListener("ts:forecast", on);
    return () => window.removeEventListener("ts:forecast", on);
  }, [symbol, compact]);

  // The forecast is made from daily bars, so draw it on a daily chart with enough past around it.
  useEffect(() => {
    if (fc && tf !== "1D") setState((cur) => ({ ...cur, range: "6M", tf: "1D" }));
  }, [fc, tf]);

  const chooseRange = (r: RangeId) => {
    setNotice(false);
    setState((cur) => ({ ...cur, range: r, tf: RANGES[r].intervals.includes(cur.tf) ? cur.tf : RANGES[r].defaultTf }));
  };

  const resetView = () => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.priceScale("right").applyOptions({ autoScale: true });
    chart.timeScale().setVisibleLogicalRange({ from: 0, to: candlesRef.current.length + 5 });
    setNotice(false);
  };

  const clearDrawings = () => {
    setDrawings([]);
    try {
      window.localStorage.removeItem(`ts.draw.${symbol}`);
    } catch {
      /* ignore */
    }
  };

  const screenshot = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const canvas = chart.takeScreenshot();
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${symbol}-${tf}.png`;
    a.click();
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void wrapRef.current?.requestFullscreen?.();
  };

  const addCompare = () => {
    const s = compareInput.trim().toUpperCase();
    if (s && s !== symbol && !compare.includes(s) && compare.length < 3) setCompare([...compare, s]);
    setCompareInput("");
  };

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2500);
  };

  const addDrawing = (price: number) => {
    const next = [...drawings, price].slice(-30);
    setDrawings(next);
    try {
      window.localStorage.setItem(`ts.draw.${symbol}`, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const clearIndicators = () => update({ indicators: [], custom: [] });

  // Our own context menu with chart actions at the clicked price (instead of the browser's image menu).
  const openMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (compact || !mainRef.current) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const price = mainRef.current.coordinateToPrice(e.clientY - rect.top);
    if (price == null) return;
    setMenu({ x: Math.min(e.clientX - rect.left, rect.width - 230), y: Math.min(e.clientY - rect.top, rect.height - 330), price: Number(price) });
  };

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  const menuAction = async (action: string) => {
    const m = menu;
    setMenu(null);
    if (!m) return;
    const px = Number(m.price.toPrecision(8));
    if (action === "line") addDrawing(px);
    else if (action === "alert") {
      const fd = new FormData();
      fd.set("symbol", symbol);
      fd.set("price", String(px));
      const r = await createAlertAction(null, fd);
      notify(r?.error ?? r?.ok ?? "Alert created.");
    } else if (action === "buy" || action === "sell") {
      window.dispatchEvent(new CustomEvent("ts:prefill-order", { detail: { symbol, side: action, type: "limit", price: px } }));
      notify(`Order ticket set: ${action} limit at ${formatPrice(px)}`);
    } else if (action === "copy") {
      await navigator.clipboard?.writeText(String(px)).catch(() => {});
      notify(`Copied ${formatPrice(px)}`);
    } else if (action === "reset") resetView();
    else if (action === "screenshot") screenshot();
    else if (action === "clearLines") clearDrawings();
    else if (action === "clearIndicators") clearIndicators();
  };

  const shown = legend ?? candles[candles.length - 1];
  const prevClose = shown ? candles[Math.max(0, candles.findIndex((c) => c.time === shown.time) - 1)]?.close : undefined;
  const chg = shown && prevClose ? ((shown.close - prevClose) / prevClose) * 100 : 0;
  const style = height === "fill" ? { height: "100%" } : { height };

  return (
    <div ref={wrapRef} className={`relative flex flex-col ${fullscreen ? "bg-bg p-3" : ""}`} style={fullscreen ? { height: "100vh" } : style}>
      {!compact && (
        <div className="flex flex-wrap items-center gap-1 border-b border-line pb-2" role="toolbar" aria-label="Chart tools">
          <div className="flex rounded-lg bg-surface-2/70 p-0.5" role="group" aria-label="Period">
            {RANGE_ORDER.map((r) => (
              <button key={r} type="button" onClick={() => chooseRange(r)} aria-pressed={range === r} title={RANGES[r].name} className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors ${range === r ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>
                {RANGES[r].label}
              </button>
            ))}
          </div>
          <div className="flex rounded-lg bg-surface-2/70 p-0.5" role="group" aria-label="Candle interval">
            {RANGES[range].intervals.map((v) => (
              <button key={v} type="button" onClick={() => { setNotice(false); update({ tf: v }); }} aria-pressed={tf === v} title={`${TIMEFRAMES[v].label} candles`} className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors ${tf === v ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>
                {TIMEFRAMES[v].label}
              </button>
            ))}
          </div>
          <div className="relative">
            <button type="button" className="tool-btn" onClick={() => setTypeMenu((v) => !v)} aria-expanded={typeMenu} aria-haspopup="menu">
              <ChartCandlestick className="size-4" aria-hidden /> <span className="hidden sm:inline">{TYPES.find((x) => x.id === state.type)?.label}</span>
            </button>
            {typeMenu && (
              <div role="menu" className="card absolute left-0 top-9 z-20 w-44 p-1 shadow-xl shadow-black/50">
                {TYPES.map((x) => (
                  <button key={x.id} role="menuitemradio" aria-checked={state.type === x.id} type="button" onClick={() => { update({ type: x.id }); setTypeMenu(false); }} className={`block w-full rounded-md px-3 py-1.5 text-left text-sm hover:bg-surface-2 ${state.type === x.id ? "text-brand" : ""}`}>
                    {x.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button type="button" className="tool-btn" onClick={() => setPanel(true)}>
            <Sigma className="size-4" aria-hidden /> Indicators{state.indicators.length + state.custom.length ? <span className="rounded bg-brand/15 px-1.5 text-[10px] text-brand">{state.indicators.length + enabledCustom.length}</span> : null}
          </button>
          <form onSubmit={(e) => { e.preventDefault(); addCompare(); }} className="flex items-center">
            <label htmlFor={`cmp-${symbol}`} className="sr-only">Compare symbol</label>
            <input id={`cmp-${symbol}`} value={compareInput} onChange={(e) => setCompareInput(e.target.value)} placeholder="Compare…" className="h-8 w-24 rounded-l-lg border border-line-strong bg-surface-2 px-2 text-xs outline-none focus:border-brand/60" maxLength={20} />
            <button type="submit" className="tool-btn h-8 rounded-l-none border-l-0" aria-label="Add comparison"><Plus className="size-3.5" aria-hidden /></button>
          </form>
          <button type="button" className={`tool-btn ${drawMode ? "border-amber-300/60 text-amber-300" : ""}`} onClick={() => setDrawMode((v) => !v)} aria-pressed={drawMode} title="Click the chart to draw a horizontal line">
            <Ruler className="size-4" aria-hidden /> <span className="hidden md:inline">{drawMode ? "Click chart…" : "Draw line"}</span>
          </button>
          {drawings.length > 0 && <button type="button" className="tool-btn" onClick={clearDrawings} title="Remove drawn lines"><Minus className="size-4" aria-hidden /> {drawings.length}</button>}
          <button type="button" className={`tool-btn ${fc ? "text-brand" : ""}`} onClick={() => setFc((v) => (v ? null : "2w"))} aria-pressed={!!fc} title="Plot the price forecast on the chart">
            <LineChart className="size-4" aria-hidden /> <span className="hidden md:inline">Forecast</span>
          </button>
          <button type="button" className={`tool-btn ${state.log ? "text-brand" : ""}`} onClick={() => update({ log: !state.log })} aria-pressed={state.log}>Log</button>
          <button type="button" className={`tool-btn ${state.volume ? "text-brand" : ""}`} onClick={() => update({ volume: !state.volume })} aria-pressed={state.volume}>Vol</button>
          <div className="ml-auto flex items-center gap-1">
            <button type="button" className="tool-btn" onClick={screenshot} aria-label="Download chart image"><Camera className="size-4" aria-hidden /></button>
            {fullChartHref && <a href={fullChartHref} className="tool-btn" aria-label="Open full chart"><LineChart className="size-4" aria-hidden /></a>}
            <button type="button" className="tool-btn" onClick={toggleFullscreen} aria-label={fullscreen ? "Exit full screen" : "Full screen"}>
              {fullscreen ? <Shrink className="size-4" aria-hidden /> : <Expand className="size-4" aria-hidden />}
            </button>
          </div>
        </div>
      )}

      <div className={`relative min-h-0 flex-1 ${drawMode ? "cursor-crosshair" : ""}`} onContextMenu={openMenu}>
        <div ref={hostRef} className="absolute inset-0" />
        {fc && !compact && (
          <div className="absolute left-2 top-2 z-10 flex items-center gap-1 rounded-lg border border-line-strong bg-surface/90 px-2 py-1 text-[11px] shadow">
            <span className="font-semibold text-brand">Forecast</span>
            {(["1w", "2w", "1m"] as const).map((x) => (
              <button key={x} type="button" aria-pressed={fc === x} onClick={() => setFc(x)} className={`rounded px-1.5 py-0.5 font-semibold ${fc === x ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>{x === "1w" ? "1W" : x === "2w" ? "2W" : "1M"}</button>
            ))}
            <span className="text-faint">{!fcEntry ? "loading…" : isForecast(fcEntry) ? "line = likely path · inner 50% · outer 80% range" : fcEntry.error}</span>
            <button type="button" onClick={() => setFc(null)} aria-label="Hide forecast" className="text-muted hover:text-ink"><X className="size-3.5" aria-hidden /></button>
          </div>
        )}
        {menu && (
          <div role="menu" style={{ left: Math.max(4, menu.x), top: Math.max(4, menu.y) }} onPointerDown={(e) => e.stopPropagation()} className="card absolute z-30 w-56 p-1 text-sm shadow-2xl shadow-black/60">
            <p className="num px-3 py-1.5 text-xs text-faint">At {formatPrice(menu.price)}</p>
            {[
              ["alert", Bell, `Add alert at ${formatPrice(menu.price)}`],
              ["line", Ruler, "Draw horizontal line here"],
              ["buy", TrendingUp, `Buy limit at ${formatPrice(menu.price)}`],
              ["sell", TrendingDown, `Sell limit at ${formatPrice(menu.price)}`],
              ["copy", Copy, "Copy price"],
              ["reset", RotateCcw, "Reset chart view"],
              ["screenshot", Camera, "Save chart image"],
              ...(drawings.length ? [["clearLines", Minus, "Remove drawn lines"] as const] : []),
              ...(state.indicators.length + enabledCustom.length ? [["clearIndicators", Eraser, "Remove all indicators"] as const] : []),
            ].map(([id, Icon, label]) => (
              <button key={id as string} role="menuitem" type="button" onClick={() => void menuAction(id as string)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-3 py-1.5 text-left hover:bg-surface-2">
                <Icon className="size-4 text-muted" aria-hidden /> {label as string}
              </button>
            ))}
          </div>
        )}
        {toast && <div role="status" className="absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-lg border border-line-strong bg-surface-2 px-3 py-1.5 text-xs shadow-lg">{toast}</div>}
      {!compact && (
        <div className="pointer-events-none absolute left-1 top-1 z-10 flex max-w-[90%] flex-col gap-1 text-[11px]">
          {shown && (
            <div className="num flex flex-wrap gap-x-2 gap-y-0.5 rounded bg-bg/90 px-1.5 py-0.5">
              <span className="font-semibold text-ink">{symbol}</span>
              {hydrated && <span className="text-ink" title="Time of this candle">{barTime(shown.time, tf, true)}</span>}
              <span className="text-muted">O <span className="text-ink">{formatPrice(shown.open)}</span></span>
              <span className="text-muted">H <span className="text-ink">{formatPrice(shown.high)}</span></span>
              <span className="text-muted">L <span className="text-ink">{formatPrice(shown.low)}</span></span>
              <span className="text-muted">C <span className="text-ink">{formatPrice(shown.close)}</span></span>
              <span className={chg >= 0 ? "text-gain" : "text-loss"}>{chg >= 0 ? "+" : ""}{chg.toFixed(2)}%</span>
              <span className="text-muted">Vol <span className="text-ink">{formatVolume(shown.volume)}</span></span>
            </div>
          )}
          <div className="pointer-events-auto flex flex-wrap gap-1">
            {state.indicators.map((a) => {
              const def = findIndicator(a.id);
              if (!def) return null;
              return (
                <span key={a.uid} className="inline-flex items-center gap-1 rounded bg-bg/90 px-1.5 py-0.5">
                  <span className="size-1.5 rounded-full" style={{ background: def.outputs[0].color }} />
                  {indicatorLabel(state.indicators, a.uid)}{def.params.length ? ` (${def.params.map((p) => a.params[p.key] ?? p.default).join(", ")})` : ""}
                  <button type="button" aria-label={`Remove ${def.short}`} className="text-faint hover:text-loss" onClick={() => update({ indicators: state.indicators.filter((x) => x.uid !== a.uid) })}><X className="size-3" aria-hidden /></button>
                </span>
              );
            })}
            {enabledCustom.map((c) => (
              <span key={c.id} className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${formulaErrors[c.id] ? "bg-loss/15 text-loss" : "bg-bg/70"}`} title={formulaErrors[c.id]}>
                <span className="size-1.5 rounded-full" style={{ background: c.color }} />
                {c.name}
                <button type="button" aria-label={`Hide ${c.name}`} className="text-faint hover:text-loss" onClick={() => update({ custom: state.custom.filter((x) => x !== c.id) })}><X className="size-3" aria-hidden /></button>
              </span>
            ))}
            {compare.map((s) => (
              <span key={s} className="inline-flex items-center gap-1 rounded bg-bg/90 px-1.5 py-0.5">
                vs {s}
                <button type="button" aria-label={`Remove ${s}`} className="text-faint hover:text-loss" onClick={() => setCompare(compare.filter((x) => x !== s))}><X className="size-3" aria-hidden /></button>
              </span>
            ))}
            {state.indicators.length + enabledCustom.length > 1 && (
              <button type="button" onClick={clearIndicators} className="inline-flex items-center gap-1 rounded bg-bg/90 px-1.5 py-0.5 text-faint hover:text-loss">
                <Eraser className="size-3" aria-hidden /> Clear all
              </button>
            )}
          </div>
        </div>
      )}

        {notice && range !== "ALL" && (
          <div role="status" className="absolute left-1/2 top-12 z-20 w-[min(92%,440px)] -translate-x-1/2 rounded-xl border border-brand/30 bg-surface-2 p-3 text-xs shadow-2xl shadow-black/60">
            <p className="text-sm font-semibold text-ink">You have selected {RANGES[range].name} · {TIMEFRAMES[tf].label} candles</p>
            <p className="mt-1 text-muted">This chart only shows that period, so older data isn&apos;t available here. Choose a longer period to see more:</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {RANGE_ORDER.slice(RANGE_ORDER.indexOf(range) + 1).map((r) => (
                <button key={r} type="button" onClick={() => chooseRange(r)} className="rounded-md border border-line-strong px-2 py-1 font-semibold text-ink hover:border-brand/60 hover:text-brand">{RANGES[r].name}</button>
              ))}
              <button type="button" onClick={resetView} className="ml-auto rounded-md px-2 py-1 font-semibold text-muted hover:text-ink">Go back</button>
            </div>
          </div>
        )}
        {loading && <div className="absolute inset-0 grid place-items-center text-sm text-muted">Loading {symbol} · {RANGES[range].name} · {TIMEFRAMES[tf].label}…</div>}
        {error && !loading && <div role="alert" className="absolute inset-x-0 top-1/2 text-center text-sm text-loss">{error}</div>}
      </div>

      {panel && (
        <IndicatorPanel
          active={state.indicators}
          customEnabled={state.custom}
          custom={customIndicators}
          currency={currency}
          onClose={() => setPanel(false)}
          onAdd={(id) => {
            const def = findIndicator(id);
            if (!def) return;
            const params = paramsForNewCopy(def, state.indicators.filter((a) => a.id === id).map((a) => a.params));
            update({ indicators: [...state.indicators, { uid: `${id}-${Date.now()}`, id, params }].slice(-16) });
          }}
          onClearAll={clearIndicators}
          onChangeParams={(uid, params) => update({ indicators: state.indicators.map((a) => (a.uid === uid ? { ...a, params } : a)) })}
          onRemove={(uid) => update({ indicators: state.indicators.filter((a) => a.uid !== uid) })}
          onToggleCustom={(id) => update({ custom: state.custom.includes(id) ? state.custom.filter((x) => x !== id) : [...state.custom, id] })}
        />
      )}
    </div>
  );
}

export { INDICATORS };
