"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Briefcase, Home, Lightbulb, ListOrdered } from "lucide-react";

const ITEMS = [
  { href: "/dashboard", label: "Home", icon: Home, mobile: true, desktop: false },
  { href: "/markets", label: "Markets", icon: BarChart3, mobile: true, desktop: true },
  { href: "/ideas", label: "Insights", icon: Lightbulb, mobile: true, desktop: true },
  { href: "/portfolio", label: "Portfolio", icon: Briefcase, mobile: true, desktop: true },
  { href: "/orders", label: "Orders", icon: ListOrdered, mobile: true, desktop: true },
];

function useActive() {
  const path = usePathname();
  return (href: string) => path === href || path.startsWith(`${href}/`) || (href === "/markets" && (path.startsWith("/stocks") || path.startsWith("/chart") || path.startsWith("/screener") || path.startsWith("/analyze"))) || (href === "/ideas" && path.startsWith("/predictions"));
}

export function TopNav() {
  const active = useActive();
  return (
    <nav className="hidden items-center gap-0.5 xl:flex" aria-label="Primary">
      {ITEMS.filter((i) => i.desktop).map((i) => (
        <Link prefetch={false} key={i.href} href={i.href} aria-current={active(i.href) ? "page" : undefined} className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${active(i.href) ? "bg-surface-2 text-ink" : "text-muted hover:text-ink"}`}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export function BottomNav() {
  const active = useActive();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] xl:hidden" aria-label="Primary">
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {ITEMS.filter((i) => i.mobile).map((i) => (
          <li key={i.href}>
            <Link prefetch={false} href={i.href} aria-current={active(i.href) ? "page" : undefined} className={`flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 text-[11px] font-medium ${active(i.href) ? "text-brand" : "text-faint"}`}>
              <i.icon className="size-5" aria-hidden />
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
