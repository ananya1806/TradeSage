"use client";

import { useEffect, useState } from "react";
import { Clock, X } from "lucide-react";
import { useFeedInfo } from "@/lib/live";

/** Regular sessions in each exchange's own time zone (holidays not included). */
const EXCHANGES = [
  { id: "NY", name: "New York", index: "NYSE · Nasdaq", tz: "America/New_York", open: [9, 30], close: [16, 0] },
  { id: "LDN", name: "London", index: "LSE", tz: "Europe/London", open: [8, 0], close: [16, 30] },
  { id: "MUM", name: "Mumbai", index: "NSE · BSE", tz: "Asia/Kolkata", open: [9, 15], close: [15, 30] },
  { id: "SHA", name: "Shanghai", index: "SSE", tz: "Asia/Shanghai", open: [9, 30], close: [15, 0] },
  { id: "TKY", name: "Tokyo", index: "TSE", tz: "Asia/Tokyo", open: [9, 0], close: [15, 30] },
] as const;

type Wall = { y: number; mo: number; d: number; h: number; mi: number; wd: string };

/** Wall-clock fields of an instant in the given time zone. */
function wallParts(tz: string, at: Date): Wall {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { y: Number(get("year")), mo: Number(get("month")), d: Number(get("day")), h: Number(get("hour")), mi: Number(get("minute")), wd: get("weekday") };
}

/** The real instant (ms) at which the wall clock in `tz` reads y-mo-d h:mi. DST-safe. */
function zonedToMs(tz: string, y: number, mo: number, d: number, h: number, mi: number) {
  const target = Date.UTC(y, mo - 1, d, h, mi);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const w = wallParts(tz, new Date(guess));
    const shown = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi);
    const diff = target - shown;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

/** Whether the regular session is on, and the exact ms until it next closes (if open) or opens (if not). */
function sessionState(tz: string, open: readonly number[], close: readonly number[], now: Date) {
  const w = wallParts(tz, now);
  const t = now.getTime();
  const weekend = w.wd === "Sat" || w.wd === "Sun";
  const mins = w.h * 60 + w.mi;
  const isOpen = !weekend && mins >= open[0] * 60 + open[1] && mins < close[0] * 60 + close[1];
  if (isOpen) return { isOpen, ms: zonedToMs(tz, w.y, w.mo, w.d, close[0], close[1]) - t };
  // Next weekday whose open time is still ahead (today only if we are before the bell).
  for (let add = 0; add < 8; add++) {
    const day = new Date(Date.UTC(w.y, w.mo - 1, w.d + add));
    const dow = day.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const at = zonedToMs(tz, day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), open[0], open[1]);
    if (at > t) return { isOpen, ms: at - t };
  }
  return { isOpen, ms: 0 };
}

/** Ticking H:MM; minutes round up so it reaches 0:00 exactly at the bell. */
function formatHm(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 60000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function localTime(tz: string, now: Date) {
  return new Intl.DateTimeFormat([], { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
}

/** A round analog dial with hour, minute and a smooth second hand. */
function Dial({ now }: { now: Date }) {
  const s = now.getSeconds() + now.getMilliseconds() / 1000;
  const m = now.getMinutes() + s / 60;
  const h = (now.getHours() % 12) + m / 60;
  return (
    <svg viewBox="-50 -50 100 100" className="size-28 shrink-0" role="img" aria-label="Analog clock">
      <circle r="47" className="fill-surface-2" stroke="rgba(148,163,184,0.25)" strokeWidth="1.5" />
      {Array.from({ length: 60 }, (_, i) => {
        const big = i % 5 === 0;
        return <line key={i} y1={big ? -40 : -43} y2={-45} transform={`rotate(${i * 6})`} stroke={big ? "#f8fafc" : "rgba(148,163,184,0.5)"} strokeWidth={big ? 1.6 : 0.7} />;
      })}
      <line y1="4" y2="-24" transform={`rotate(${h * 30})`} stroke="#f8fafc" strokeWidth="3" strokeLinecap="round" />
      <line y1="6" y2="-35" transform={`rotate(${m * 6})`} stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
      <line y1="8" y2="-38" transform={`rotate(${s * 6})`} stroke="#5eead4" strokeWidth="1" strokeLinecap="round" />
      <circle r="2.4" fill="#5eead4" />
    </svg>
  );
}

/**
 * Small floating clock, bottom right. The pill shows the time and date; tapping it opens a watch
 * face with the local time zone and whether each major exchange is in its regular session.
 */
export function ClockWidget() {
  const [now, setNow] = useState<Date | null>(null);
  const [open, setOpen] = useState(false);
  const feed = useFeedInfo();

  useEffect(() => {
    setNow(new Date());
    // The dial sweeps smoothly only while it is open; the pill needs one tick a second.
    const id = setInterval(() => setNow(new Date()), open ? 250 : 1000);
    return () => clearInterval(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!now) return null;
  const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const date = now.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const zone = new Intl.DateTimeFormat([], { timeZoneName: "long" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? "";
  const zoneShort = new Intl.DateTimeFormat([], { timeZoneName: "short" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? "";

  return (
    <div className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-[4.75rem] z-40 xl:bottom-6 xl:right-[5.25rem]">
      <div
        className={`origin-bottom-right overflow-hidden border border-line-strong bg-surface shadow-xl shadow-black/50 transition-[width,height,border-radius] duration-300 ease-out ${open ? "h-[19.5rem] w-[20rem] rounded-3xl" : "h-12 w-[8.75rem] rounded-full"}`}
      >
        {!open ? (
          <button type="button" onClick={() => setOpen(true)} aria-label={`Clock ${time}, ${date}. Open watch`} className="flex size-full cursor-pointer flex-col items-center justify-center leading-none transition-colors hover:bg-surface-2">
            <span className="num text-[15px] font-semibold tracking-tight">{time}</span>
            <span className="mt-1 text-[10px] text-muted">{date}</span>
          </button>
        ) : (
          <div className="flex size-full flex-col p-4">
            <div className="flex items-start justify-between">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-muted"><Clock className="size-3.5" aria-hidden /> Your time · {zoneShort}</p>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close watch" className="-m-1 cursor-pointer rounded-lg p-1 text-muted hover:bg-surface-2 hover:text-ink"><X className="size-4" aria-hidden /></button>
            </div>
            <div className="mt-2 flex items-center gap-3">
              <Dial now={now} />
              <div className="min-w-0">
                <p className="num text-2xl font-semibold leading-none tracking-tight">{time}</p>
                <p className="mt-1.5 text-xs text-muted">{date}</p>
                <p className="mt-1 truncate text-[10px] text-faint" title={zone}>{zone}</p>
              </div>
            </div>
            <ul className="mt-3 space-y-1.5 border-t border-line pt-3" aria-label="Exchange sessions">
              {EXCHANGES.map((x) => {
                const { isOpen: o, ms } = sessionState(x.tz, x.open, x.close, now);
                return (
                  <li key={x.id} className="flex items-center gap-2 text-xs" title={`${x.name} (${x.index}) regular session ${x.open[0]}:${String(x.open[1]).padStart(2, "0")}–${x.close[0]}:${String(x.close[1]).padStart(2, "0")} local time (holidays not included)`}>
                    <span className={`size-1.5 rounded-full ${o ? "bg-gain" : "bg-faint/60"}`} aria-hidden />
                    <span className="w-16 font-medium">{x.name}</span>
                    <span className="num min-w-0 flex-1 text-muted">{localTime(x.tz, now)}</span>
                    <span className={`num text-right text-[11px] font-semibold ${o ? "text-gain" : "text-faint"}`}>
                      {o ? "closes in" : "opens in"} {formatHm(ms)} HR
                    </span>
                  </li>
                );
              })}
            </ul>
            {feed.simulated && <p className="mt-2 rounded-lg bg-amber-300/10 px-2 py-1 text-[10px] text-amber-300">Price feed unreachable: prices are simulated.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
