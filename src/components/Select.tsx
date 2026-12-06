"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export type Option = { value: string; label: string; hint?: string };

/**
 * A dropdown that looks the same everywhere (native lists can't be styled), with keyboard support.
 * Submits its value through a hidden input, so it works inside normal and action forms.
 */
export function Select({ name, options, defaultValue, label, className = "", onChange }: { name?: string; options: Option[]; defaultValue?: string; label: string; className?: string; onChange?: (value: string) => void }) {
  const [value, setValue] = useState(defaultValue ?? options[0]?.value ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const pick = (v: string) => {
    setValue(v);
    setOpen(false);
    onChange?.(v);
  };

  return (
    <div ref={ref} className={`relative ${className}`}>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        type="button"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        aria-haspopup="listbox"
        onClick={() => {
          setActive(Math.max(0, options.findIndex((o) => o.value === value)));
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) return setOpen(true);
            setActive((a) => Math.min(options.length - 1, Math.max(0, a + (e.key === "ArrowDown" ? 1 : -1))));
          } else if ((e.key === "Enter" || e.key === " ") && open) {
            e.preventDefault();
            pick(options[active].value);
          } else if (e.key === "Escape") setOpen(false);
        }}
        className="input flex cursor-pointer items-center justify-between gap-2 text-left"
      >
        <span className="min-w-0 truncate">
          <span className="font-medium">{current?.label}</span>
          {current?.hint && <span className="ml-2 text-sm text-muted">{current.hint}</span>}
        </span>
        <ChevronDown className={`size-4 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <ul id={id} ref={listRef} role="listbox" aria-label={label} className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-line-strong bg-surface p-1 shadow-2xl shadow-black/70">
          {options.map((o, i) => (
            <li key={o.value} role="option" aria-selected={o.value === value}>
              <button type="button" onClick={() => pick(o.value)} onMouseEnter={() => setActive(i)} className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm ${i === active ? "bg-surface-3" : ""}`}>
                <span className="min-w-0 truncate"><span className="font-medium">{o.label}</span>{o.hint && <span className="ml-2 text-muted">{o.hint}</span>}</span>
                {o.value === value && <Check className="size-4 shrink-0 text-brand" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
