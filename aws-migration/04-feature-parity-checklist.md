# TradeSage: feature parity checklist

**Requirement:** the AWS version replicates the current application. Every feature that works on Vercel must work on AWS. Nothing is dropped.

**Baseline:** commit `838a188`, the latest on GitHub at the audit. Confirm in the Vercel dashboard that this is the commit currently deployed.

An item is ticked only when it has been tried on Vercel **and** on the AWS URL and behaves the same. Nothing is ticked yet.

## Pages (25)
| Done | Route | What to check |
|---|---|---|
| [ ] | `/` | Landing page, ticker tape, market board, hero chart |
| [ ] | `/register` | All 12 account currencies, welcome credits, show/hide password |
| [ ] | `/login` | Login, wrong password, too many attempts |
| [ ] | `/dashboard` | Balances, holdings, live values |
| [ ] | `/markets` | All markets and asset classes, heatmap, gainers and losers |
| [ ] | `/screener` | Filters and sortable columns |
| [ ] | `/stocks/[symbol]` | Quote, valuation badge, company tabs, unknown symbol handling |
| [ ] | `/chart/[symbol]` | All chart types and timeframes, compare, log scale, drawings, screenshot, full screen, right-click menu, trades on chart |
| [ ] | `/financials/[symbol]` | Peers, quarters, P&L, balance sheet, cash flow, ratios, investors, documents, logos |
| [ ] | `/analyze/[symbol]` | Four horizons, probabilities and ranges, options lab, AI view |
| [ ] | `/portfolio` | Live P&L, allocation, equity curve, risk metrics, coach cards and AI summary |
| [ ] | `/orders` | Open and closed orders, cancel |
| [ ] | `/history` | Trades and cash ledger |
| [ ] | `/watchlist` | Add, remove |
| [ ] | `/alerts` | Create, cancel, trigger, notification bell |
| [ ] | `/predictions` | Generate, list, hit/miss accuracy |
| [ ] | `/ideas` | Each market, breadth, bullish and bearish setups |
| [ ] | `/lab` | Entry page |
| [ ] | `/backtest` | Every built-in strategy and custom script |
| [ ] | `/leaderboard` | Sharpe and return, weekly and all-time |
| [ ] | `/time-travel` | Scenario list |
| [ ] | `/time-travel/[id]` | All six scenarios (COVID 2020, GFC 2008, 2021 rally, 2022 bear, dot-com, India 2020), company search, scoring, leaderboard, AI debrief |
| [ ] | `/settings` | Profile, password, currency switch, CSV exports, account reset |
| [ ] | `/admin` | Signup grant, user list |
| [ ] | `/admin/users/[id]` | Credit, debit, refill, disable, delete, user history |

## API routes (13)
| Done | Route |
|---|---|
| [ ] | `/api/quotes` (including its side effect: order matching and alerts) |
| [ ] | `/api/candles` |
| [ ] | `/api/search` |
| [ ] | `/api/ideas` |
| [ ] | `/api/forecast` |
| [ ] | `/api/scenario` |
| [ ] | `/api/scenario/history` |
| [ ] | `/api/chat` |
| [ ] | `/api/export/trades` |
| [ ] | `/api/export/ledger` |
| [ ] | `/api/feed-check` |
| [ ] | `/api/health` |
| [ ] | `/api/cron/sweep` (replaced by an EventBridge schedule with the same work) |

## Actions (27)
| Done | Area | Actions |
|---|---|---|
| [ ] | Auth | `registerAction`, `loginAction`, `logoutAction` |
| [ ] | Trading | `placeOrderAction`, `bracketAction`, `cancelOrderAction` |
| [ ] | Watchlist and alerts | `toggleWatchAction`, `addWatchAction`, `createAlertAction`, `cancelAlertAction`, `markAlertsSeenAction` |
| [ ] | Account | `updateProfileAction`, `changePasswordAction`, `changeCurrencyAction`, `resetAccountAction` |
| [ ] | AI | `predictAction`, `coachSummaryAction`, `horizonNarrativeAction`, `draftIndicatorAction` |
| [ ] | Indicators and scenarios | `saveCustomIndicatorAction`, `deleteCustomIndicatorAction`, `submitScenarioAction` |
| [ ] | Admin | `setSignupGrantAction`, `adjustCreditsAction`, `refillAction`, `toggleDisabledAction`, `deleteUserAction` |

## Behaviour that spans pages
| Done | Behaviour |
|---|---|
| [ ] | Live ticks over the Yahoo websocket, polling fallback, pause when hidden or idle, price flash |
| [ ] | Global search, exchange clocks and open/close countdown, desktop and mobile navigation |
| [ ] | Chat assistant on every signed-in page, 120 messages a day |
| [ ] | All 21 indicators, parameters, favourites, custom script language, AI drafting |
| [ ] | Market, limit, stop, bracket and after-market orders; fractional crypto and forex |
| [ ] | Multi-currency trading with FX conversion |
| [ ] | Daily AI quotas and platform limits (`src/lib/limits.ts`) |
| [ ] | Rule-based fallback when AI is unavailable; labelled simulated prices when the feed is down |
| [ ] | Scheduled sweep: fills crossed orders and resolves predictions |
| [ ] | Security headers from `next.config.ts` |

## Where AWS could change behaviour
| Change | Effect | Handling |
|---|---|---|
| Cognito login | Password rules and screens may differ | Same screens and the same 10-character rule; email verification is an added step (`/verify`); existing Vercel accounts are not carried over |
| Groq to Bedrock | AI wording differs | Same inputs, output shape, quotas and fallback |
| Request time limits | Chat, ideas and scenario routes allow 45-60 s today; API Gateway defaults to 29 s | Raise the limit or cache results, and test these three first |
| DynamoDB | Sorting, counts and totals move from SQL into code | Existing tests must pass unchanged in intent |
| Yahoo from AWS | Could be blocked or throttled | Week-one check |
| Account reset | Was one Postgres transaction; now batched deletes, then one transaction for the new balance | A reset that stops part-way can be run again to finish |
| Audit defects 1-6 | Fixing them changes behaviour | Replicate first; fix afterwards as separate, listed changes |
