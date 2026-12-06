"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/actions/types";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

export function FormMessage({ state }: { state: FormState }) {
  if (!state) return null;
  if (state.error)
    return (
      <p role="alert" className="rounded-lg border border-loss/30 bg-loss/10 px-3 py-2 text-sm text-loss">
        {state.error}
      </p>
    );
  if (state.ok)
    return (
      <p role="status" className="rounded-lg border border-gain/30 bg-gain/10 px-3 py-2 text-sm text-gain">
        {state.ok}
      </p>
    );
  return null;
}

export function ActionForm({ action, children, className = "space-y-3", resetOnSuccess = false }: { action: Action; children: React.ReactNode; className?: string; resetOnSuccess?: boolean }) {
  // React 19 clears uncontrolled fields after every action. On errors we hand the typed values
  // back (never passwords) so people do not have to retype everything.
  const wrapped: Action = async (prev, formData) => {
    const res = await action(prev, formData);
    if (!res?.error) return res;
    const values: Record<string, string> = {};
    formData.forEach((v, k) => {
      if (typeof v === "string" && !/password|confirm/i.test(k)) values[k] = v;
    });
    return { ...res, values };
  };
  const [state, formAction] = useActionState(wrapped, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (resetOnSuccess && state?.ok) ref.current?.reset();
    if (state?.error && state.values && ref.current) {
      for (const [name, value] of Object.entries(state.values)) {
        const el = ref.current.elements.namedItem(name);
        if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) el.value = value;
      }
    }
  }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      <FormMessage state={state} />
    </form>
  );
}

export function Submit({ children, className = "btn-primary w-full", name, value }: { children: React.ReactNode; className?: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} disabled={pending} className={className} aria-busy={pending}>
      {pending ? <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-label="Working" /> : children}
    </button>
  );
}
