"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eraser, Loader2, Search, Sparkles, Star, Trash2, X } from "lucide-react";
import { INDICATORS, findIndicator, indicatorLabel } from "@/lib/indicatorRegistry";
import { FORMULA_FUNCTIONS, FORMULA_VARIABLES, validateFormula } from "@/lib/formula";
import { saveCustomIndicatorAction, deleteCustomIndicatorAction, draftIndicatorAction } from "@/actions/indicators";
import { ActionForm, Submit } from "@/components/ActionForm";

export type CustomIndicator = { id: string; name: string; formula: string; placement: "overlay" | "pane"; color: string };
type Active = { uid: string; id: string; params: Record<string, number> };

const EXAMPLE = `// EMA ribbon spread with a signal line
fast = ema(close, 9)
slow = ema(close, 21)
plot(fast - slow, "Spread")
plot(sma(fast - slow, 9), "Signal")`;

export function IndicatorPanel(props: {
  active: Active[];
  customEnabled: string[];
  custom: CustomIndicator[];
  currency: string;
  onClose: () => void;
  onAdd: (id: string) => void;
  onChangeParams: (uid: string, params: Record<string, number>) => void;
  onRemove: (uid: string) => void;
  onClearAll: () => void;
  onToggleCustom: (id: string) => void;
}) {
  const [tab, setTab] = useState<"builtin" | "custom">("builtin");
  const [q, setQ] = useState("");
  const [formula, setFormula] = useState(EXAMPLE);
  const dialogRef = useRef<HTMLDivElement>(null);
  const formulaError = useMemo(() => validateFormula(formula), [formula]);
  const [name, setName] = useState("EMA spread");
  const [placement, setPlacement] = useState<"overlay" | "pane">("pane");
  const [draftState, draftAction, drafting] = useActionState(draftIndicatorAction, null);
  const [favs, setFavs] = useState<string[]>([]);
  useEffect(() => {
    try {
      setFavs(JSON.parse(window.localStorage.getItem("ts.ind.fav") ?? "[]"));
    } catch {
      /* ignore */
    }
  }, []);
  const toggleFav = (id: string) => {
    const next = favs.includes(id) ? favs.filter((f) => f !== id) : [...favs, id];
    setFavs(next);
    try {
      window.localStorage.setItem("ts.ind.fav", JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };
  const list = INDICATORS.filter((i) => !q || `${i.name} ${i.short}`.toLowerCase().includes(q.toLowerCase()));
  const groups: [string, typeof list][] = [
    ["Favorites", list.filter((i) => favs.includes(i.id))] as [string, typeof list],
    ...[...new Set(list.map((i) => i.group))].map((g) => [g, list.filter((i) => i.group === g)] as [string, typeof list]),
  ].filter(([, items]) => items.length > 0);
  const countOf = (id: string) => props.active.filter((a) => a.id === id).length;

  const closeRef = useRef(props.onClose);
  closeRef.current = props.onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    dialogRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Portalled to <body> so a fixed or z-indexed chart container can't trap it under the header.
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3" onClick={props.onClose}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Indicators" onClick={(e) => e.stopPropagation()} className="card flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden shadow-2xl shadow-black/60 outline-none">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <div className="flex rounded-lg bg-surface-2/70 p-0.5" role="tablist">
            {(["builtin", "custom"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => setTab(t)} className={`rounded-md px-3 py-1.5 text-sm font-semibold ${tab === t ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>
                {t === "builtin" ? "Technicals" : "Custom scripts"}
              </button>
            ))}
          </div>
          <button type="button" onClick={props.onClose} className="ml-auto rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Close"><X className="size-4" aria-hidden /></button>
        </div>

        {tab === "builtin" ? (
          <div className="grid min-h-0 flex-1 md:grid-cols-[1fr_1fr]">
            <div className="min-h-0 overflow-y-auto border-line p-3 md:border-r">
              <label className="relative block">
                <span className="sr-only">Search indicators</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search RSI, MACD, Bollinger…" className="input h-10 pl-9 text-sm" autoFocus />
              </label>
              {groups.map(([g, items]) => (
                <div key={g} className="mt-3">
                  <p className={`label mb-1 flex items-center gap-1 px-1 ${g === "Favorites" ? "text-amber-400" : ""}`}>{g === "Favorites" && <Star className="size-3 fill-current" aria-hidden />}{g}</p>
                  {items.map((i) => {
                    const fav = favs.includes(i.id);
                    const n = countOf(i.id);
                    return (
                      <div key={i.id} className="group flex items-center rounded-lg hover:bg-surface-2">
                        <button type="button" onClick={() => toggleFav(i.id)} aria-pressed={fav} aria-label={fav ? `Unstar ${i.name}` : `Star ${i.name}`} className={`p-2 ${fav ? "text-amber-400" : "text-faint opacity-60 hover:text-amber-400 group-hover:opacity-100"}`}>
                          <Star className={`size-3.5 ${fav ? "fill-current" : ""}`} aria-hidden />
                        </button>
                        <button type="button" onClick={() => props.onAdd(i.id)} className="flex flex-1 items-center justify-between py-2 pr-2 text-left text-sm">
                          <span>{i.name}{n > 0 && <span className="ml-2 rounded bg-brand/15 px-1.5 text-[11px] font-semibold text-brand">{n} on chart</span>}</span>
                          <span className="text-xs text-faint">{i.placement === "overlay" ? "on price" : "new pane"}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="min-h-0 overflow-y-auto p-3">
              <div className="mb-2 flex items-center justify-between px-1">
                <p className="label">On this chart{props.active.length ? ` · ${props.active.length}` : ""}</p>
                {props.active.length + props.customEnabled.length > 0 && (
                  <button type="button" onClick={props.onClearAll} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-muted hover:bg-surface-2 hover:text-loss">
                    <Eraser className="size-3.5" aria-hidden /> Remove all
                  </button>
                )}
              </div>
              {props.active.length === 0 && <p className="px-1 text-sm text-muted">Nothing yet. Pick an indicator on the left.</p>}
              <ul className="space-y-2">
                {props.active.map((a) => {
                  const def = findIndicator(a.id);
                  if (!def) return null;
                  return (
                    <li key={a.uid} className="rounded-xl border border-line bg-surface-2/50 p-3">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2 text-sm font-medium"><span className="size-2 rounded-full" style={{ background: def.outputs[0].color }} />{def.name}{indicatorLabel(props.active, a.uid) !== def.short && <span className="text-faint">#{indicatorLabel(props.active, a.uid).split(" ").pop()}</span>}</span>
                        <button type="button" onClick={() => props.onRemove(a.uid)} className="rounded p-1 text-faint hover:text-loss" aria-label={`Remove ${def.name}`}><Trash2 className="size-4" aria-hidden /></button>
                      </div>
                      {def.params.length > 0 && (
                        <div className="mt-2 grid grid-cols-3 gap-2">
                          {def.params.map((p) => (
                            <label key={p.key} className="text-xs text-muted">
                              {p.label}
                              <input
                                type="number"
                                inputMode="decimal"
                                min={p.min}
                                max={p.max}
                                step={p.step ?? 1}
                                defaultValue={a.params[p.key] ?? p.default}
                                onBlur={(e) => props.onChangeParams(a.uid, { ...a.params, [p.key]: Number(e.target.value) })}
                                className="input mt-1 h-9 text-sm"
                              />
                            </label>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[1fr_1.2fr]">
            <div className="border-line p-3 md:border-r">
              <p className="label mb-2 px-1">Your scripts</p>
              {props.custom.length === 0 && <p className="px-1 text-sm text-muted">Write your first indicator on the right. Scripts are saved to your account and work on every chart.</p>}
              <ul className="space-y-1.5">
                {props.custom.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2">
                    <input type="checkbox" id={`ci-${c.id}`} checked={props.customEnabled.includes(c.id)} onChange={() => props.onToggleCustom(c.id)} className="size-4 accent-[#22c55e]" />
                    <label htmlFor={`ci-${c.id}`} className="flex flex-1 items-center gap-2 text-sm"><span className="size-2 rounded-full" style={{ background: c.color }} />{c.name}<span className="text-xs text-faint">{c.placement === "overlay" ? "on price" : "pane"}</span></label>
                    <form action={deleteCustomIndicatorAction}>
                      <input type="hidden" name="id" value={c.id} />
                      <button className="rounded p-1 text-faint hover:text-loss" aria-label={`Delete ${c.name}`}><Trash2 className="size-4" aria-hidden /></button>
                    </form>
                  </li>
                ))}
              </ul>
              <div className="mt-4 rounded-xl bg-surface-2/50 p-3 text-xs leading-relaxed text-muted">
                <p className="font-semibold text-ink">TradeSage Script</p>
                <p className="mt-1">One statement per line. Assign with <code className="text-brand">name = expr</code>, draw with <code className="text-brand">plot(expr, &quot;Label&quot;)</code> or a bare expression. Use <code className="text-brand">close[1]</code> for the previous bar and <code className="text-brand">cond ? a : b</code>.</p>
                <p className="mt-2"><span className="text-ink">Data:</span> {FORMULA_VARIABLES.join(", ")}</p>
                <p className="mt-1"><span className="text-ink">Functions:</span> {FORMULA_FUNCTIONS.join(", ")}</p>
              </div>
            </div>
            <div className="p-3">
              <form action={draftAction} className="mb-4 rounded-xl border border-brand/25 bg-brand/5 p-3">
                <label className="block text-xs font-semibold text-ink">
                  <span className="inline-flex items-center gap-1.5"><Sparkles className="size-3.5 text-brand" aria-hidden /> Draft with AI</span>
                  <textarea name="description" rows={2} maxLength={1200} required placeholder="e.g. Show when the 9 EMA crosses above the 21 EMA while RSI is under 70, plotted as a spike" className="mt-1.5 w-full rounded-lg border border-line-strong bg-surface-2 p-2.5 text-sm font-normal text-ink outline-none focus:border-brand/60" />
                </label>
                <button disabled={drafting} className="btn-ghost mt-2 h-9 w-full text-sm">
                  {drafting ? <><Loader2 className="size-4 animate-spin" aria-hidden /> Drafting…</> : "Draft script"}
                </button>
                {draftState?.error && <p role="alert" className="mt-2 text-xs text-loss">{draftState.error}</p>}
                {draftState?.draft && (
                  <div className="mt-3 space-y-2 rounded-lg border border-line bg-bg/60 p-3 text-xs leading-relaxed text-muted">
                    <p className="text-sm font-semibold text-ink">{draftState.draft.name} <span className="font-normal text-faint">· {draftState.draft.placement === "overlay" ? "on price" : "own pane"}</span></p>
                    {draftState.draft.understanding.goal && <p><span className="font-semibold text-ink">What you asked for:</span> {draftState.draft.understanding.goal}</p>}
                    {draftState.draft.understanding.inputs.length > 0 && <p><span className="font-semibold text-ink">Uses:</span> {draftState.draft.understanding.inputs.join(" · ")}</p>}
                    {draftState.draft.understanding.calculation.length > 0 && (
                      <div><p className="font-semibold text-ink">Calculates:</p><ol className="ml-4 list-decimal">{draftState.draft.understanding.calculation.map((c, i) => <li key={i}>{c}</li>)}</ol></div>
                    )}
                    {draftState.draft.understanding.useCase && <p><span className="font-semibold text-ink">Use case:</span> {draftState.draft.understanding.useCase}</p>}
                    {draftState.draft.understanding.output && <p><span className="font-semibold text-ink">Output:</span> {draftState.draft.understanding.output}</p>}
                    <pre className="overflow-x-auto rounded-md bg-surface-2 p-2 font-mono text-[12px] text-ink">{draftState.draft.formula}</pre>
                    <button
                      type="button"
                      className="btn-primary h-8 w-full text-xs"
                      onClick={() => {
                        const d = draftState.draft!;
                        setFormula(d.formula);
                        setName(d.name);
                        setPlacement(d.placement);
                      }}
                    >
                      Use this script
                    </button>
                    <p className="text-[10px] text-faint">AI-generated content can be wrong. Check the formula and test it on the chart before relying on it.</p>
                  </div>
                )}
              </form>
              <ActionForm action={saveCustomIndicatorAction} className="space-y-3">
                <div className="grid grid-cols-[1fr_auto_auto] gap-2">
                  <label className="text-xs text-muted">Name<input name="name" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className="input mt-1 h-10 text-sm" /></label>
                  <label className="text-xs text-muted">Show<select name="placement" value={placement} onChange={(e) => setPlacement(e.target.value as "overlay" | "pane")} className="select mt-1 h-10 text-sm"><option value="pane">New pane</option><option value="overlay">On price</option></select></label>
                  <label className="text-xs text-muted">Colour<input name="color" type="color" defaultValue="#5eead4" className="mt-1 block h-10 w-12 cursor-pointer rounded-lg border border-line-strong bg-surface-2" /></label>
                </div>
                <label className="block text-xs text-muted">
                  Formula
                  <textarea name="formula" value={formula} onChange={(e) => setFormula(e.target.value)} spellCheck={false} rows={9} className="mt-1 w-full rounded-xl border border-line-strong bg-surface-2 p-3 font-mono text-[13px] leading-relaxed text-ink outline-none focus:border-brand/60" aria-describedby="formula-status" />
                </label>
                <p id="formula-status" className={`text-xs ${formulaError ? "text-loss" : "text-gain"}`}>{formulaError ?? "Looks good."}</p>
                <Submit className="btn-primary w-full">Save script</Submit>
              </ActionForm>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
