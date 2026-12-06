import Link from "next/link";

export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#f8fafc" />
      <path d="M8 21.5v-5M13 21.5V10.5M18 21.5v-8M23 21.5v-11.5" stroke="#020617" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ href = "/", compactOnMobile = false }: { href?: string; compactOnMobile?: boolean }) {
  return (
    <Link prefetch={false} href={href} className="flex shrink-0 cursor-pointer items-center gap-2.5 font-semibold tracking-tight" aria-label="TradeSage home">
      <LogoMark />
      <span className={`text-[17px] ${compactOnMobile ? "hidden sm:inline" : ""}`}>TradeSage</span>
    </Link>
  );
}
