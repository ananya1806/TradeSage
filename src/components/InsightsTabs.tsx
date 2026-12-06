import Link from "next/link";

/** Market ideas and AI predictions live together under one "Insights" destination. */
export function InsightsTabs({ active }: { active: "ideas" | "predictions" }) {
  const tabs = [
    { id: "ideas", href: "/ideas", label: "Market ideas", hint: "Setups and breadth by market" },
    { id: "predictions", href: "/predictions", label: "AI predictions", hint: "Your scored forecasts" },
  ] as const;
  return (
    <div className="inline-flex rounded-xl border border-line bg-surface-2/60 p-1" role="tablist" aria-label="Insights">
      {tabs.map((t) => (
        <Link prefetch={false} key={t.id} href={t.href} role="tab" aria-selected={active === t.id} title={t.hint} className={`cursor-pointer rounded-lg px-4 py-1.5 text-sm font-semibold ${active === t.id ? "bg-bg text-ink" : "text-muted hover:text-ink"}`}>
          {t.label}
        </Link>
      ))}
    </div>
  );
}
