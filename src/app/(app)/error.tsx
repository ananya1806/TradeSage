"use client";

import { useEffect } from "react";

/** Something failed while loading a page (most often a slow or unreachable market data source). */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">This page couldn&apos;t load</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">Market data may be briefly unavailable. Nothing was changed on your account. Please try again.</p>
      <button type="button" onClick={reset} className="btn-primary btn-sm mt-6">Try again</button>
    </div>
  );
}
