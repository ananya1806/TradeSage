import Link from "next/link";

export type CompanyTab = "chart" | "analysis" | "peers" | "quarters" | "pl" | "balance" | "cash" | "ratios" | "investors" | "documents";

const TABS: { id: CompanyTab; label: string }[] = [
  { id: "chart", label: "Chart" },
  { id: "analysis", label: "Analysis" },
  { id: "peers", label: "Peers" },
  { id: "quarters", label: "Quarters" },
  { id: "pl", label: "Profit & Loss" },
  { id: "balance", label: "Balance Sheet" },
  { id: "cash", label: "Cash Flow" },
  { id: "ratios", label: "Ratios" },
  { id: "investors", label: "Investors" },
  { id: "documents", label: "Documents" },
];

/** One row of tabs shared by every page about a single company. */
export function CompanyTabs({ symbol, active }: { symbol: string; active: CompanyTab }) {
  const enc = encodeURIComponent(symbol);
  const href = (id: CompanyTab) => (id === "chart" ? `/stocks/${enc}` : id === "analysis" ? `/analyze/${enc}` : `/financials/${enc}?tab=${id}`);
  return (
    <nav className="-mx-3 overflow-x-auto border-b border-line px-3 sm:mx-0 sm:px-0" aria-label={`${symbol} sections`}>
      <ul className="flex min-w-max gap-1">
        {TABS.map((t) => (
          <li key={t.id}>
            <Link prefetch={false} href={href(t.id)} aria-current={active === t.id ? "page" : undefined} className={`-mb-px block cursor-pointer whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${active === t.id ? "border-brand text-ink" : "border-transparent text-muted hover:text-ink"}`}>
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
