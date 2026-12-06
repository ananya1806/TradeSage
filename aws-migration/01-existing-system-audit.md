# TradeSage: audit of the existing system

Audited 5 Dec 2026 against `noobacker/Virtual-Stock-Trading-Simulator`, default branch, commit `838a188`.

**How each claim was checked**
- *Code*: read in the repository.
- *Live*: checked on https://tradersage.vercel.app (landing page, sign-up form, `/api/health`, `/api/feed-check`).
- *CI*: the last five GitHub Actions runs, including the one for `838a188`, passed. Tests were **not** run locally.
- Signed-in features were **not** exercised on the live site (no account was created).
- The Vercel dashboard was not inspected, so the production database host and environment variables come from the repo's deployment guide.

## 1. How TradeSage works today

TradeSage is **one Next.js 16 application** (App Router, React 19, TypeScript). It is not a React single-page app with a separate backend. Pages are rendered on the server, forms call **server actions**, and a few **route handlers** under `/api` serve JSON. All of that runs as Vercel functions. Data lives in **PostgreSQL** through Drizzle ORM (the deployment guide specifies Neon). AI text comes from **Groq**. Prices come from **Yahoo Finance's unofficial endpoints**, which need no key.

Size: 25 pages, 13 API routes, 27 server actions, 14 database tables, about 114 test cases.

```mermaid
flowchart LR
  B[Browser]
  subgraph Vercel
    CDN[Vercel CDN]
    N[Next.js functions<br/>pages, server actions, /api]
    CR[Vercel Cron<br/>21:30 UTC Mon-Fri]
  end
  PG[(PostgreSQL<br/>Neon per deploy guide)]
  Y[Yahoo Finance<br/>HTTP, unofficial]
  YS[Yahoo streaming websocket]
  G[Groq API]
  O[Google News RSS, SEC EDGAR,<br/>logo services]

  B -->|1 pages, forms, polling| CDN
  CDN -->|2 cache miss| N
  CR -->|3 GET /api/cron/sweep + CRON_SECRET| N
  N -->|4 SQL, row locks| PG
  N -->|5 quotes, candles, FX, fundamentals| Y
  B -->|6 live ticks, direct| YS
  N -->|7 analysis, coach, chat| G
  N -->|8 headlines, filings| O
  B -->|logos| O
```

1. The browser loads server-rendered pages, submits forms (server actions) and polls `/api/quotes`.
2. The CDN caches public market endpoints (`/api/quotes` for 4 s); everything else reaches a function.
3. Once each weekday the cron job fills crossed limit/stop orders and resolves old predictions.
4. Functions read and write Postgres. Trades run in one transaction that locks the account row.
5. Prices, charts, FX rates and company data are fetched from Yahoo on demand.
6. Real-time ticks go straight from Yahoo to the browser and cost the server nothing.
7. AI features call Groq (`openai/gpt-oss-120b` by default) and fall back to rule-based text.
8. News, filings and logos come from free public sources.

### What happens on a market order
`OrderTicket` → server action in `src/actions/trade.ts` → session cookie checked → `executeTrade` in `src/lib/trading.ts`: server fetches the price and FX rate, opens a transaction, locks the account and position rows (`FOR UPDATE`), checks cash or shares, updates both, writes the trade, cash ledger and activity log, commits. The browser never sends a price.

## 2. Component inventory

| Component | What it does | Where in repo | Runs today | Migration action |
|---|---|---|---|---|
| UI pages and components | 25 pages, charts, order ticket | `src/app`, `src/components` | Vercel + browser | Re-host (keep code) |
| Server actions | All mutations | `src/actions/*` | Vercel functions | Keep, re-point auth and data calls |
| API routes | quotes, candles, search, ideas, forecast, scenario, chat, exports, health, feed-check, cron | `src/app/api/*` | Vercel functions | Keep; move cron to EventBridge |
| Trading and orders | Execution, limit/stop/bracket/after-market | `src/lib/trading.ts`, `orders.ts` | Vercel functions | Rewrite data access for DynamoDB |
| Wallet, portfolio, risk, coach, leaderboard | Accounting and analytics | `src/lib/wallet.ts`, `portfolio.ts`, `risk.ts`, `coach.ts`, `leaderboard.ts` | Vercel functions | Keep maths, rewrite queries |
| Authentication | scrypt hashes, HS256 JWT cookie (7 days), DB login throttle, `user`/`admin` roles | `src/lib/auth.ts`, `users.ts`, `src/actions/auth.ts` | Vercel + Postgres | Replace with Cognito |
| Database | 14 tables, 5 SQL migrations | `src/db/schema.ts`, `drizzle/` | External Postgres | Replace with DynamoDB (decision D2) |
| Market data | Quotes, candles, search, FX, in-memory cache, outage breaker, simulated fallback | `src/lib/market/*` | Vercel functions | Keep Yahoo, add shared cache |
| Live stream | Websocket + protobuf decoder | `src/lib/yahooStream.ts`, `live.ts` | Browser | No change |
| AI | 4 Groq fetch functions plus callers | `src/lib/ai.ts`, `aiDraft.ts`, `chatContext.ts` | Groq | Replace transport with Bedrock |
| Scheduled job | Order sweep, prediction resolution | `src/app/api/cron/sweep`, `vercel.json` | Vercel Cron | EventBridge Scheduler + Lambda |
| Order/alert matching | Also runs as a side effect of `/api/quotes` | `src/lib/marketEvents.ts` | Vercel functions | Keep, and add a scheduled matcher |
| Backtester, options maths, analysis | Run client-side | `src/lib/backtest.ts`, `analysis.ts` | Browser | No change |
| Build and seed | `vercel-build` migrates DB and seeds admin | `package.json`, `scripts/` | Vercel build | Replace with IaC + seed script |
| CI | type-check, tests, build | `.github/workflows/ci.yml` | GitHub Actions | Keep, add deploy job |
| Alternative host | Oracle VM scripts | `deploy/oracle/` | Not known to be in use | Ignore |

### Environment variables
| Variable | Purpose | On AWS |
|---|---|---|
| `DATABASE_URL` | Postgres | Removed with DynamoDB (IAM role instead) |
| `AUTH_SECRET` | Signs session JWT | Removed with Cognito |
| `GROQ_API_KEY`, `GROQ_MODEL` | AI | Replaced by Bedrock IAM permission and a model ID |
| `CRON_SECRET` | Protects sweep route | Removed; EventBridge invokes Lambda directly |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Admin bootstrap | Cognito `admin` group |
| `NEXT_PUBLIC_SITE_URL` | Metadata | CloudFront or custom domain URL |
| `SEC_CONTACT_EMAIL` | SEC User-Agent | Lambda configuration |
| `NEXT_PUBLIC_LOGO_DEV_TOKEN`, `NEXT_PUBLIC_LIVE_POLL_MS` | Optional | Build-time configuration |

## 3. Feature inventory

Status key: **Built** = implemented in code. **External** = built, depends on a third party. **Partial**. **Missing**.

| Feature | Status | Notes |
|---|---|---|
| Sign-up, login, logout, password change | Built | Sign-up form confirmed live. No email verification or password reset |
| Live quotes, charts, search, screener, heatmap | External (Yahoo) | Feed confirmed live for AAPL and RELIANCE.NS (the latter about 15 min delayed) |
| 21 indicators and custom script language | Built | |
| AI indicator drafting | External (Groq) | |
| Market, limit, stop, bracket, after-market orders | Built | See defects below |
| Multi-currency wallets | External (Yahoo FX) | |
| Portfolio, history, CSV export, account reset | Built | Equity curve is rebuilt from the ledger on demand; there is no snapshot job |
| Watchlist | Built | |
| Price alerts | Partial against proposal | In-app bell only; no email |
| Risk metrics and rule-based coach | Built | |
| AI coach summary, stock analysis, chat assistant | External (Groq) | Daily quotas per user |
| Predictions scored after 5 days | Built | |
| Forecast, valuation, company financials, peers | External (Yahoo, SEC) | |
| News headlines | External (Google News) | No per-ticker sentiment score |
| Trade ideas | Built | |
| Leaderboard (Sharpe or return, weekly and all-time) | Built | Computed in memory, capped at 500 users |
| Time-Travel (6 scenarios) | External (Yahoo history) | Data is **not** pre-loaded into storage, contrary to the proposal |
| Backtester | Built | Was a stretch goal |
| Admin console | Built | |
| Email notifications | Missing | |
| Copy trading, social feed | Missing | Stretch goal |
| Load test and cost report | Missing | Stretch goal |

## 4. Discrepancies between sources

| Topic | Proposal / diagram says | Repository does |
|---|---|---|
| Frontend | React SPA served from a private S3 bucket, no server rendering | Next.js with server rendering and server actions |
| Backend | One Lambda per responsibility behind API Gateway | One Next.js app |
| Database | DynamoDB | PostgreSQL |
| Auth | Cognito | Custom scrypt + JWT cookie |
| Market data | Finnhub or Alpha Vantage, key in Secrets Manager | Yahoo, keyless |
| Price freshness | Trades need a price under 90 s old | No age check |
| Quote refresh | Every 5 min into a DynamoDB cache | On demand, per-instance memory cache |
| AI | Bedrock (small model) | Groq |
| Region, IaC | us-east-1, SAM or CDK, CodePipeline | None; GitHub Actions does CI only |
| Team size | Proposal: 3. Diagram: 4 names | You say 2 will do this work |
| README | 10 s polling, 70 tests | Code polls every 5 s; about 114 tests |

The live site's response headers confirm it is served by Vercel. The repository is **private**, so your teammate needs to be given access.

Your local copy in `Virtual-Stock-Trading-Simulator/` is **5 commits behind** GitHub and has uncommitted changes to the architecture HTML/PDF plus an untracked `docs/figma/` folder. I did not touch it. Commit or back up those files before pulling.

## 5. Defects found by reading the code

These are not reproduced by a test yet. The first three contradict the project's "correctness" claim and are likely viva questions.

| # | Problem | Where | Fix during migration |
|---|---|---|---|
| 1 | If Yahoo is unreachable, curated symbols get a **simulated** quote marked `open`, and `executeTrade` never checks `source`, so a trade can fill at an invented price | `src/lib/market/index.ts:99`, `simulated.ts:105`, `trading.ts:92` | Reject trades unless the quote is live |
| 2 | On a feed failure the last cached price is reused with no age limit | `market/index.ts:98` | Enforce the 90 s rule |
| 3 | If FX lookup fails, hard-coded reference rates are used, and trades do not check the `live` flag | `market/fx.ts:15-44`, `trading.ts:101` | Reject cross-currency trades on a fallback rate |
| 4 | Order fill commits the trade, then marks the order filled in a separate write. A crash between them leaves the order stuck in `filling` | `orders.ts:108-118` | Put order status in the same DynamoDB transaction |
| 5 | Market orders have no idempotency key, so a retried request can trade twice | `trading.ts` | Client request ID with a conditional put |
| 6 | Login throttle keys on the first `x-forwarded-for` value, which a client can influence behind some proxies (including CloudFront) | `src/actions/auth.ts:27` | Goes away with Cognito |
