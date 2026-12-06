import Link from "next/link";
import { Bell } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/db";
import { getAccount } from "@/lib/wallet";
import { unseenAlertCount } from "@/lib/alerts";
import { formatMoney } from "@/lib/money";
import { AccountMenu } from "@/components/AccountMenu";
import { Logo } from "@/components/Logo";
import { BottomNav, TopNav } from "@/components/AppNav";
import { GlobalSearch } from "@/components/live/GlobalSearch";
import { TickerTape } from "@/components/live/TickerTape";
import { ClockWidget } from "@/components/live/ClockWidget";
import { ChatBot } from "@/components/ChatBot";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const db = await getDb();
  const [account, alertsCount] = await Promise.all([getAccount(db, user.id), unseenAlertCount(db, user.id)]);
  return (
    <div className="pb-24 pt-[89px] xl:pb-10">
      <header className="fixed inset-x-0 top-0 z-30 border-b border-line bg-bg">
        <div className="relative z-20 mx-auto flex h-14 max-w-[1440px] items-center gap-3 px-3 sm:px-5">
          <Logo href="/screener" compactOnMobile />
          <TopNav />
          <GlobalSearch className="min-w-0 flex-1 xl:max-w-md" />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Link prefetch={false} href="/history?tab=cash" className="num hidden rounded-lg border border-line px-2.5 py-1.5 text-sm transition-colors hover:border-line-strong md:block" title="Cash available">
              {formatMoney(account.cashCents, account.currency)}
            </Link>
            <Link prefetch={false} href="/alerts" className="relative cursor-pointer rounded-lg p-2 text-muted transition-colors hover:bg-surface-2 hover:text-ink" aria-label={`Alerts${alertsCount ? `, ${alertsCount} new` : ""}`}>
              <Bell className="size-5" aria-hidden />
              {alertsCount > 0 && <span className="num absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-loss px-1 text-[10px] font-bold text-white">{alertsCount}</span>}
            </Link>
            <AccountMenu name={user.name} email={user.email} cash={formatMoney(account.cashCents, account.currency)} isAdmin={user.role === "admin"} />
          </div>
        </div>
        <div className="relative z-0"><TickerTape /></div>
      </header>
      <main className="mx-auto max-w-[1440px] px-3 pt-5 sm:px-5">{children}</main>
      <ClockWidget />
      <ChatBot userId={user.id} />
      <BottomNav />
    </div>
  );
}
