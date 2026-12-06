import { tone } from "@/lib/ui";

export function Stat({ label, value, sub, subValue }: { label: string; value: React.ReactNode; sub?: React.ReactNode; subValue?: number }) {
  return (
    <div className="card card-pad">
      <p className="label">{label}</p>
      <p className="num mt-1.5 text-2xl font-semibold tracking-tight sm:text-[28px]">{value}</p>
      {sub != null && <p className={`num mt-1 text-sm ${subValue != null ? tone(subValue) : "text-muted"}`}>{sub}</p>}
    </div>
  );
}

export function SourceBadge({ source }: { source: "live" | "simulated" }) {
  return source === "live" ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-gain/10 px-2 py-0.5 text-xs font-medium text-gain">
      <span className="size-1.5 rounded-full bg-gain" /> Live data
    </span>
  ) : (
    <span title="The live market feed is unreachable, so prices are simulated." className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/10 px-2 py-0.5 text-xs font-medium text-amber-300">
      <span className="size-1.5 rounded-full bg-amber-300" /> Simulated prices
    </span>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="card card-pad grid place-items-center gap-2 py-12 text-center">
      <p className="font-medium">{title}</p>
      <p className="max-w-sm text-sm text-muted">{body}</p>
      {action}
    </div>
  );
}

export function TableWrap({ children }: { children: React.ReactNode }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[560px] divide-y divide-line">{children}</table>
    </div>
  );
}

export const Disclaimer = () => (
  <p className="text-xs leading-relaxed text-faint">
    TradeSage is a real-time trading simulator that uses virtual money, so you can try trades without risking real funds. It is not financial advice.
  </p>
);
