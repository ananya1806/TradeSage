import Link from "next/link";
import { getFundamentals, hasFundamentals } from "@/lib/market/fundamentals";
import { valuate, type Verdict } from "@/lib/valuation";
import { formatPrice } from "@/lib/money";

const TONE: Record<Verdict, string> = {
  "Significantly undervalued": "text-gain",
  Undervalued: "text-gain",
  "Fairly valued": "text-ink",
  Overvalued: "text-loss",
  "Significantly overvalued": "text-loss",
};

/** One-line fair-value estimate for the stock header. Renders nothing when there is no usable data. */
export async function ValuationBadge({ symbol, price, currency }: { symbol: string; price: number; currency: string }) {
  if (!hasFundamentals(symbol)) return null;
  const f = await getFundamentals(symbol).catch(() => null);
  if (!f) return null;
  const r = valuate({ ...f.valuationInputs, price, currency });
  if (!r.fair || !r.verdict || r.gapPct == null) return null;
  return (
    <Link prefetch={false} href={`/analyze/${encodeURIComponent(symbol)}?tab=valuation`} className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-line bg-surface-2/50 px-3 py-1.5 text-xs transition-colors hover:border-brand/40" title="Open the valuation: scenarios, sensitivity and assumptions">
      <span className="text-muted">Fair value (estimate)</span>
      <span className="num font-semibold text-ink">{formatPrice(r.fair.base, currency)}</span>
      <span className={`font-semibold ${TONE[r.verdict]}`}>{r.confidence === "Low" ? "Inconclusive" : r.verdict} · {r.gapPct >= 0 ? "+" : "−"}{Math.abs(r.gapPct).toFixed(0)}%</span>
      <span className="text-faint">{r.confidence} confidence →</span>
    </Link>
  );
}
