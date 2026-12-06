import Link from "next/link";
import { ArrowRight, Bell, Bot, CandlestickChart, Code2, FlaskConical, Globe2, History, Layers, Lightbulb, ShieldCheck, Stethoscope, Trophy } from "lucide-react";
import { SCENARIOS } from "@/lib/scenarios";
import { Logo } from "@/components/Logo";
import { TickerTape } from "@/components/live/TickerTape";
import { HeroChart } from "@/components/landing/HeroChart";
import { MarketBoard } from "@/components/landing/MarketBoard";
import { INDICATORS } from "@/lib/indicatorRegistry";
import { INSTRUMENTS, MARKETS } from "@/lib/market/catalog";
import { ACCOUNT_CURRENCIES } from "@/lib/market/fx";

const FACTS = [
  { k: String(MARKETS.length), v: "markets & asset classes" },
  { k: `${INSTRUMENTS.length}+`, v: "curated instruments, plus global search" },
  { k: String(INDICATORS.length), v: "built-in indicators" },
  { k: String(ACCOUNT_CURRENCIES.length), v: "account currencies" },
];

const SCRIPT = `fast = ema(close, 9)
slow = ema(close, 21)
plot(fast - slow, "Momentum")
plot(crossover(fast, slow) ? close : na, "Buy signal")`;

const FAQ = [
  ["Is it really free?", "Yes. There are no paid plans and no card is ever requested. You start with virtual cash and can trade every market."],
  ["Where do prices come from?", "Public market data from Yahoo Finance, refreshed every 10 seconds while a market is open. Exchanges can delay quotes by up to 15 minutes. If the feed is ever unreachable, the app switches to clearly labelled simulated prices rather than showing stale numbers as live."],
  ["Can I trade Indian, Chinese or Japanese stocks?", "Yes: NSE and BSE, Shanghai and Shenzhen, Hong Kong, Tokyo, London, Frankfurt, Paris, Amsterdam, Toronto, Sydney and Seoul, plus crypto, forex and commodity futures. Foreign trades convert into your account currency at the live exchange rate."],
  ["Is the AI giving financial advice?", "No. Predictions come from a transparent statistical model with AI commentary, and each one is scored against what the market actually did, so you can judge it yourself. TradeSage is a simulator that uses virtual money, and nothing here is financial advice."],
  ["What happens to my data?", "Your account holds only what the simulator needs: name, email, a hashed password and your virtual trades. Nothing is sold or shared."],
];

export default function Home() {
  return (
    <div className="overflow-x-clip">
      <header className="sticky top-0 z-40 border-b border-line bg-bg">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <Logo />
          <nav className="hidden items-center gap-5 text-sm text-muted md:flex" aria-label="Sections">
            <a href="#markets" className="cursor-pointer transition-colors hover:text-ink">Markets</a>
            <a href="#features" className="cursor-pointer transition-colors hover:text-ink">Features</a>
            <a href="#faq" className="cursor-pointer transition-colors hover:text-ink">FAQ</a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link href="/login" className="btn-ghost btn-sm">Log in</Link>
            <Link href="/register" className="btn-primary btn-sm">Sign up</Link>
          </div>
        </div>
        <TickerTape />
      </header>

      <section className="relative">
        <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-14 sm:px-6 lg:grid-cols-[1fr_1.1fr] lg:pb-24 lg:pt-20">
          <div>
            <p className="text-sm font-medium text-brand">Paper trading for every market</p>
            <h1 className="mt-4 text-balance text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-6xl">
              Every market.<br />Real prices.<br /><span className="text-muted">Zero risk.</span>
            </h1>
            <p className="mt-6 max-w-lg text-pretty text-lg leading-relaxed text-muted">
              Trade US, Indian, Chinese, Japanese and European stocks, crypto, forex and gold with live prices, pro-grade charts and {INDICATORS.length} indicators, starting with $100,000 in virtual cash.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/register" className="btn-primary h-12 px-6 text-base">Sign up free <ArrowRight className="size-4" aria-hidden /></Link>
              <a href="#markets" className="btn-ghost h-12 px-6 text-base">See live markets</a>
            </div>
            <p className="mt-4 text-sm text-faint">Free. No card. Works on phone and desktop.</p>
          </div>
          <HeroChart />
        </div>
      </section>

      <section className="border-y border-line bg-surface/40">
        <dl className="mx-auto grid max-w-6xl grid-cols-2 divide-line px-4 sm:px-6 md:grid-cols-4 md:divide-x">
          {FACTS.map((f) => (
            <div key={f.v} className="px-2 py-6 md:px-6">
              <dt className="num text-3xl font-semibold tracking-tight">{f.k}</dt>
              <dd className="mt-1 text-sm text-muted">{f.v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="markets" className="mx-auto max-w-6xl scroll-mt-28 px-4 py-20 sm:px-6">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">The world&apos;s markets, live</h2>
            <p className="mt-2 max-w-xl text-muted">These numbers are real and refresh while you read. One account trades all of them, converting currencies for you.</p>
          </div>
          <Link href="/register" className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-brand hover:underline">Start trading these <ArrowRight className="size-4" aria-hidden /></Link>
        </div>
        <MarketBoard />
      </section>

      <section id="features" className="mx-auto max-w-6xl scroll-mt-28 space-y-6 px-4 pb-20 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Built like a real trading platform</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <article className="card p-6 sm:p-8">
            <CandlestickChart className="size-6 text-brand" aria-hidden />
            <h3 className="mt-4 text-xl font-semibold">Charts traders recognise</h3>
            <p className="mt-2 text-muted">Candles, hollow candles, bars, Heikin Ashi, line, area and baseline. Seven timeframes from one minute to monthly, symbol comparison, log scale, drawn levels and one-click screenshots. Your executions and working orders appear right on the chart.</p>
            <ul className="mt-5 flex flex-wrap gap-1.5" aria-label="Built-in indicators">
              {INDICATORS.map((i) => <li key={i.id} className="rounded-md border border-line px-2 py-1 text-xs text-muted">{i.short}</li>)}
            </ul>
          </article>
          <article className="card p-6 sm:p-8">
            <Code2 className="size-6 text-brand" aria-hidden />
            <h3 className="mt-4 text-xl font-semibold">Write your own indicators</h3>
            <p className="mt-2 text-muted">TradeSage Script is a small, safe formula language. Combine moving averages, RSI, crossovers and history references, save the result and plot it on any chart.</p>
            <pre className="mt-5 overflow-x-auto rounded-xl border border-line bg-bg p-4 font-mono text-[13px] leading-relaxed text-ink"><code>{SCRIPT}</code></pre>
          </article>
          <article className="card p-6 sm:p-8">
            <Layers className="size-6 text-brand" aria-hidden />
            <h3 className="mt-4 text-xl font-semibold">Orders that behave like a broker&apos;s</h3>
            <p className="mt-2 text-muted">Market, limit and stop orders, plus stop-loss and take-profit brackets that cancel each other. Fractional quantities for crypto and forex. Every order is priced and checked on the server inside a locked transaction, so balances can never go wrong.</p>
            <div className="mt-5 grid grid-cols-3 gap-2 text-center text-sm">
              {["Market", "Limit", "Stop", "Stop-loss", "Take-profit", "OCO"].map((x) => <div key={x} className="rounded-lg border border-line py-2 text-muted">{x}</div>)}
            </div>
          </article>
          <article className="card p-6 sm:p-8">
            <Bot className="size-6 text-brand" aria-hidden />
            <h3 className="mt-4 text-xl font-semibold">AI that keeps score</h3>
            <p className="mt-2 text-muted">Ask for a view on any symbol. A transparent model reads trend, momentum, RSI and volatility, an AI writes the context from recent headlines, and every call is checked five days later. You always see the hit rate.</p>
            <div className="mt-5 rounded-xl border border-line bg-bg p-4 text-sm">
              <p className="text-xs uppercase tracking-[0.08em] text-faint">Example of the format</p>
              <p className="mt-2"><span className="font-semibold text-gain">Bullish</span> <span className="text-muted">· 61% confidence · 5-day target shown in the stock&apos;s currency</span></p>
              <p className="mt-1 text-muted">Trend, momentum and the most relevant headlines in plain English, followed by the risks.</p>
            </div>
          </article>
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[
            { icon: History, title: "Time-travel through crashes", body: `Replay ${SCENARIOS.length} real periods (the COVID crash, 2008, the dot-com bust, 2022 and more) one day at a time, then see how you did against the index.` },
            { icon: FlaskConical, title: "Backtest before you trade", body: "Run moving-average, RSI, MACD, Bollinger and breakout rules, or your own script, over years of history and compare with buy and hold." },
            { icon: Lightbulb, title: "Trade ideas, refreshed hourly", body: "Every instrument in a market scored on trend, momentum and oscillators, ranked into the strongest and weakest setups, with the reasons shown." },
            { icon: Stethoscope, title: "A coach that reads your habits", body: "Sharpe, drawdown, beta and diversification, plus feedback on concentration, over-trading and selling winners too early." },
            { icon: Globe2, title: "Trade in your currency", body: `Open your account in ${ACCOUNT_CURRENCIES.slice(0, 6).join(", ")} and more. Foreign trades convert at the live rate.` },
            { icon: Bell, title: "Alerts, watchlists, screener", body: "Price alerts, a live watchlist, a screener across every market and a sector heatmap per region." },
          ].map((f) => (
            <article key={f.title} className="card p-6">
              <f.icon className="size-6 text-brand" aria-hidden />
              <h3 className="mt-4 font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{f.body}</p>
            </article>
          ))}
        </div>
        <article className="card flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center">
          <Trophy className="size-6 shrink-0 text-brand" aria-hidden />
          <div className="flex-1">
            <h3 className="font-semibold">Clubs and classrooms</h3>
            <p className="mt-1 text-sm text-muted">A risk-adjusted leaderboard (Sharpe, not just profit), scenario leaderboards, and an admin console to set starting cash, top up any account in any currency and review every user&apos;s activity.</p>
          </div>
        </article>
      </section>

      <section className="border-y border-line bg-surface/40">
        <dl className="mx-auto grid max-w-6xl grid-cols-2 divide-line px-4 sm:px-6 md:grid-cols-4 md:divide-x">
          {FACTS.map((f) => (
            <div key={f.v} className="px-2 py-6 md:px-6">
              <dt className="num text-3xl font-semibold tracking-tight">{f.k}</dt>
              <dd className="mt-1 text-sm text-muted">{f.v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="markets" className="mx-auto max-w-6xl scroll-mt-28 px-4 py-20 sm:px-6">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">The world&apos;s markets, live</h2>
            <p className="mt-2 max-w-xl text-muted">These numbers are real and refresh while you read. One account trades all of them, converting currencies for you.</p>
          </div>
          <Link href="/register" className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-brand hover:underline">Start trading these <ArrowRight className="size-4" aria-hidden /></Link>
        </div>
        <MarketBoard />
      </section>

      <section id="features" className="mx-auto max-w-6xl scroll-mt-28 space-y-6 px-4 pb-20 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Built like a real trading platform</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <article className="card p-6 sm:p-8">
            <CandlestickChart className="size-6 text-brand" aria-hidden />
            <h3 className="mt-4 text-xl font-semibold">Charts traders recognise</h3>
            <p className="mt-2 text-muted">Candles, hollow candles, bars, Heikin Ashi, line, area and baseline. Seven timeframes from one minute to monthly, symbol comparison, log scale, drawn levels and one-click screenshots. Your executions and working orders appear right on the chart.</p>
            <ul className="mt-5 flex flex-wrap gap-1.5" aria-label="Built-in indicators">
              {INDICATORS.map((i) => <li key={i.id} className="rounded-md border border-line px-2 py-1 text-xs text-muted">{i.short}</li>)}
            </ul>
          </article>
          <article className="card p-6 sm:p-8">
            <Code2 className="size-6 text-brand" aria-hidden />
            <h3 className="mt-4 text-xl font-semibold">Write your own indicators</h3>
            <p className="mt-2 text-muted">TradeSage Script is a small, safe formula language. Combine moving averages, RSI, crossovers and history references, save the result and plot it on any chart.</p>
            <pre className="mt-5 overflow-x-auto rounded-xl border border-line bg-bg p-4 font-mono text-[13px] leading-relaxed text-ink"><code>{SCRIPT}</code></pre>
          </article>
          <article className="card p-6 sm:p-8">
            <Layers className="size-6 text-brand" aria-hidden />
            <h3 className="mt-4 text-xl font-semibold">Orders that behave like a broker&apos;s</h3>
            <p className="mt-2 text-muted">Market, limit and stop orders, plus stop-loss and take-profit brackets that cancel each other. Fractional quantities for crypto and forex. Every order is priced and checked on the server inside a locked transaction, so balances can never go wrong.</p>
            <div className="mt-5 grid grid-cols-3 gap-2 text-center text-sm">
              {["Market", "Limit", "Stop", "Stop-loss", "Take-profit", "OCO"].map((x) => <div key={x} className="rounded-lg border border-line py-2 text-muted">{x}</div>)}
            </div>
          </article>
          <article className="card p-6 sm:p-8">
            <Bot className="size-6 text-brand" aria-hidden />
            <h3 className="mt-4 text-xl font-semibold">AI that keeps score</h3>
            <p className="mt-2 text-muted">Ask for a view on any symbol. A transparent model reads trend, momentum, RSI and volatility, an AI writes the context from recent headlines, and every call is checked five days later. You always see the hit rate.</p>
            <div className="mt-5 rounded-xl border border-line bg-bg p-4 text-sm">
              <p className="text-xs uppercase tracking-[0.08em] text-faint">Example of the format</p>
              <p className="mt-2"><span className="font-semibold text-gain">Bullish</span> <span className="text-muted">· 61% confidence · 5-day target shown in the stock&apos;s currency</span></p>
              <p className="mt-1 text-muted">Trend, momentum and the most relevant headlines in plain English, followed by the risks.</p>
            </div>
          </article>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <article className="card p-6">
            <Globe2 className="size-6 text-brand" aria-hidden />
            <h3 className="mt-4 font-semibold">Trade in your currency</h3>
            <p className="mt-2 text-sm text-muted">Open your account in {ACCOUNT_CURRENCIES.slice(0, 6).join(", ")} and more. Foreign trades convert at the live rate.</p>
          </article>
          <article className="card p-6">
            <Bell className="size-6 text-brand" aria-hidden />
            <h3 className="mt-4 font-semibold">Alerts, watchlists, screener</h3>
            <p className="mt-2 text-sm text-muted">Price alerts, a live watchlist, a screener across every market and a sector heatmap per region.</p>
          </article>
          <article className="card p-6">
            <Trophy className="size-6 text-brand" aria-hidden />
            <h3 className="mt-4 font-semibold">Clubs and classrooms</h3>
            <p className="mt-2 text-sm text-muted">A leaderboard, plus an admin console to set starting cash, top up any account in any currency and review activity.</p>
          </article>
        </div>
      </section>

      <section className="border-y border-line bg-surface/40">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-16 sm:px-6 md:grid-cols-3">
          {[
            ["1", "Open an account", "Pick your currency and receive virtual cash instantly."],
            ["2", "Find a market", "Search any ticker worldwide or browse by region, sector and heatmap."],
            ["3", "Trade and learn", "Place orders, add indicators, ask the AI, and track every result."],
          ].map(([n, t, d]) => (
            <div key={n}>
              <span className="num grid size-8 place-items-center rounded-full border border-line-strong text-sm font-semibold">{n}</span>
              <h3 className="mt-4 font-semibold">{t}</h3>
              <p className="mt-1 text-sm text-muted">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="faq" className="mx-auto max-w-3xl scroll-mt-28 px-4 py-20 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight">Questions</h2>
        <div className="mt-6 divide-y divide-line border-y border-line">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
                {q}
                <span className="text-faint transition-transform group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <p className="mt-3 text-muted">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <div className="card flex flex-col items-start justify-between gap-6 p-8 sm:flex-row sm:items-center sm:p-10">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Your first trade is two minutes away.</h2>
            <p className="mt-2 text-muted">Free account, virtual cash, every market.</p>
          </div>
          <Link href="/register" className="btn-primary h-12 shrink-0 px-6 text-base">Sign up free <ArrowRight className="size-4" aria-hidden /></Link>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-xs text-faint sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2"><ShieldCheck className="size-4" aria-hidden /> A real-time simulator using virtual money. Not financial advice.</div>
          <div className="space-y-1 sm:text-right">
            <p>Market data: Yahoo Finance public data, may be delayed.</p>
            <p>Charts by <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">TradingView</a> Lightweight Charts™.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
