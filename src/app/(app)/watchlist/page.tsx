import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { watchlist } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { findInstrument } from "@/lib/market";
import { liveQuotes } from "@/lib/serverQuotes";
import { addWatchAction, toggleWatchAction } from "@/actions/misc";
import { ActionForm, Submit } from "@/components/ActionForm";
import { PageHeader } from "@/components/ui";
import { QuoteTable } from "@/components/live/QuoteTable";

export const metadata = { title: "Watchlist" };

export default async function WatchlistPage() {
  const user = await requireUser();
  const rows = await (await getDb()).select().from(watchlist).where(eq(watchlist.userId, user.id)).orderBy(desc(watchlist.createdAt));
  const initial = await liveQuotes(rows.map((r) => r.symbol));
  return (
    <div className="space-y-4">
      <PageHeader title="Watchlist" subtitle="Live prices for everything you follow, across all markets." />
      <ActionForm action={addWatchAction} resetOnSuccess className="card card-pad flex flex-col gap-2 sm:flex-row sm:items-start">
        <label className="flex-1">
          <span className="sr-only">Symbol</span>
          <input name="symbol" required maxLength={20} placeholder="Add a symbol: AAPL, TCS.NS, 0700.HK, BTC-USD, EURUSD=X" className="input" autoCapitalize="characters" />
        </label>
        <Submit className="btn-primary sm:w-auto">Add</Submit>
      </ActionForm>
      <QuoteTable
        rows={rows.map((r) => ({ symbol: r.symbol, name: initial[r.symbol]?.n ?? findInstrument(r.symbol)?.name ?? r.symbol }))}
        initial={initial}
        removeAction={toggleWatchAction}
        empty="Your watchlist is empty. Add a symbol above or tap Watch on any chart."
      />
    </div>
  );
}
