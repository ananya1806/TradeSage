# B5: final testing, audit fixes and rollback

What was checked from the build environment (no access to AWS or the live site), what is left for you, and the exact commands. Results from dev are in the tables below as they come in.

## 1. Audit defects (section 5 of the audit)

Replicate-then-fix was already done by the time B5 started: the app was running on DynamoDB and Cognito. These are the announced behaviour changes. Each has tests that run in CI.

| # | Defect | Status | Behaviour change |
|---|---|---|---|
| 1 | Trade at an invented price when the feed is down | **Fixed** | A trade needs a live price. Otherwise it is refused with `PRICE_UNAVAILABLE` (503 on the trade route). The labelled simulated price still shows on screen. The order matcher and the daily sweep ignore simulated prices. |
| 2 | Last price reused with no age limit | **Fixed** | The last real price is shown for up to 90 s after the feed stops answering; after that a catalog symbol shows a labelled simulation and any other symbol shows "unavailable". |
| 3 | Fallback FX rates settle trades | **Fixed** | A trade in a different currency from the account is refused with `FX_UNAVAILABLE` when only the approximate reference rate is available. Same-currency trades are unaffected. |
| 4 | Order marked filled in a separate write after the trade | **Fixed** | The order becomes `filled` in the same transaction as its trade. An order that hit a data outage goes back to `open` instead of `rejected`. An order left in `filling` for 10 minutes is reopened by the daily sweep (no trade can exist for it). Cancelling the other side of a bracket is still a separate write. |
| 5 | No idempotency on market orders | **Fixed (B3)** | Request IDs; repeated IDs trade once. Limit, stop and after-market orders are not covered. |
| 6 | Login throttle keyed on a spoofable header | **Gone with Cognito** | Cognito rate-limits sign-in itself. |

Also changed in B5: `/admin` now checks for an admin in the page itself, not only in its layout.

## 2. Parity checklist: where each item stands

Rule from the checklist: an item is ticked only when tried on Vercel **and** on the AWS URL. Old Vercel accounts are not migrated and I cannot reach either site, so **no box is ticked**. The "Automated" column says what a CI test already proves about the logic underneath; it does not replace clicking through the page.

| Area | Automated (CI, DynamoDB Local) | Needs you on the dev site |
|---|---|---|
| Register, login, verify, password | Cognito token checks, user creation, account tests (`cognito`, `users`, `account`) | Real sign-up with an email you control, all 12 currencies, wrong password, repeated failures |
| Orders, trades, wallets, ledger, history | `trading`, `orders`, trade function, load test | Place market, limit, stop, bracket and after-market orders on `/stocks/AAPL`; check `/orders`, `/history`, `/portfolio` agree |
| Portfolio, risk, coach | `risk`, `account` | Look at `/portfolio` with a few positions |
| Alerts | alert job tests (fire once, email once) | Create an alert, wait up to 5 minutes, see the bell and the email |
| Predictions, analysis, forecast, backtest, indicators, scenarios | `predict`, `analysis`, `forecast`, `backtest`, `indicators`, `scenarios` | Open each page once; time-travel needs all six scenarios |
| Financials, valuation | `financials`, `valuation` | `/financials/AAPL` tabs |
| AI features | `llm`, `aiDraft` (fallback on every failure) | Chat, analysis, coach, draft indicator, with the model on and off |
| Quotes, candles, search, live ticks | `feed`, `yahooStream`, `quote-cache`, `unknown` | Prices move on a stock page; the Yahoo feed answers from AWS (week-one check) |
| Admin | guards covered by the security script | Grant, credit, debit, refill, disable, delete a test user |
| CSV exports | n/a | Download trades and ledger |
| Security headers | security script | n/a |

Request time limits (from the checklist): `/api/chat` allows 45 s, `/api/ideas` and `/api/scenario` 60 s, `/api/scenario/history` 30 s, but API Gateway cuts every request off at **29 s**. Open `/ideas` for each market, run a scenario, and ask the chat a long question on dev **first**; if any times out, cache the result or move it to an asynchronous path.

## 3. Security

**Reviewed in code (no problems found unless listed):**
- Every server action checks the user (`getCurrentUser`) except sign-in and sign-up; admin actions use `assertAdmin()` inside the action.
- Every API route that returns personal data (`export/*`, `chat`) returns 401 without a session. The cron route returns 401 without its secret, which is unset on AWS.
- Trade route: user taken only from the verified token or the signed cookie; a forged event cannot reach the direct-invoke branch; ID tokens only.
- IAM: the trade and jobs functions get only DynamoDB (and SES for jobs); only the web function can invoke the trade function.

**Findings to decide on:**
1. *Public data routes cost money and have no per-user limit:* `/api/candles`, `/api/search`, `/api/forecast`, `/api/ideas`, `/api/scenario`, `/api/feed-check` are open and each can trigger upstream feed calls (some for up to 60 s). The WAF rate rule (2000 requests per IP per 5 minutes) and API throttling are the only brake. Option: require login for `/api/ideas`, `/api/scenario*` and `/api/feed-check`.
2. *`/api/quotes` is public and has a side effect:* any caller can make it match open orders and fire alerts for the symbols they name. It only does what a legitimate poll would do; low risk.
3. *No point-in-time recovery on the tables, and deleting the stack deletes the data.* Rollback of code is easy (below); rollback of data is not. Recommend turning on DynamoDB point-in-time recovery (small cost, per GB stored) and `DeletionPolicy: Retain` for the users, trades, ledger and positions tables before anyone real uses the site. Point-in-time recovery is now on for every table (17 Dec 2026). `DeletionPolicy: Retain` is not set, so deleting the stack still deletes the data.
4. *Server actions allow any `*.cloudfront.net` origin* (`next.config.ts`). This is wider than this site's own domain; tighten it to the real domain once the CloudFront domain is fixed.

**Run the automated checks** (public checks need nothing but the URL):

```
npm run security:check -- --site https://d1hvt0m8xjlhkr.cloudfront.net --bucket <StaticBucketName output> --burst
```

Add `TABLE_PREFIX=tradesage-dev COGNITO_USER_POOL_ID=<pool> COGNITO_CLIENT_ID=<client>` and your AWS profile to also run the token checks (two throwaway users, deleted afterwards). It checks: the five security headers, signed-out pages redirect to login, forged and junk session cookies, exports and chat need login, the old cron route refuses guessed secrets, the trade route refuses no token / junk token / unsigned token / access token, a user id in the body cannot move another user's money, malformed orders are 400, the S3 bucket cannot be read or listed directly, no stack traces in errors, and a burst of 300 requests is throttled.

| Run | Date | Result |
|---|---|---|
| Public checks (with `--bucket`, without `--burst`) | 17 Dec 2026 | 28 of 28 passed |
| Token checks | 17 Dec 2026 | 6 of 6 passed (34 of 34 in total) |

## 4. Load test

`npm run load:test` (see `HANDOVER.md`). Needs the concurrency limit raised first. Record the result:

| Run | Users | Requests | p50 / p95 / p99 (ms) | Requests per second | Overspend problems | Server errors |
|---|---|---|---|---|---|---|
| `--concurrency 4` | 20 | 600 | 87 / 175 / 258 | 40 | 0 | 0 (PASS) |
| `--concurrency 50` | 20 | 600 | 95 / 1340 / 1591 | 210 | 0 | 239 throttled (429) by API Gateway at 50/s, burst 100 |

Both runs: exactly 100 trades filled (5 affordable per user), every duplicate request traded once, every account reconciled.

Also look at the trade function's panels on the CloudWatch dashboard during the run.

## 5. Comparison with Vercel

Old Vercel accounts are not migrated, so compare behaviour, not data: sign up on both with fresh accounts and place the same orders. Things to compare: price shown for the same symbol (should match within the cache window of 90 s), trade P&L arithmetic, page load time (first and repeated), AI wording quality (different model by design), and the chat daily limit message after 120 messages. Note differences in the table.

| Check | Vercel | AWS | Same? |
|---|---|---|---|
| | | | |

## 6. Rollback rehearsal

Vercel stays as the fallback until the checks above pass. There are two kinds of rollback; rehearse both on dev.

**A. Code rollback (about 10 minutes, no data loss).** Deploys come from `main` through the "Deploy to AWS (dev)" workflow, which can also be run by hand on any earlier commit.
1. Note the live commit: CloudFormation stack `tradesage-dev` tags, or the last green deploy run.
2. Make a visible change on `main` (for example edit the page title) and let it deploy. Confirm it shows on the site.
3. In GitHub: Actions, "Deploy to AWS (dev)", Run workflow, choose the earlier commit's tag or a branch at that commit. (Create a tag first: `git tag known-good <sha> && git push origin known-good`.)
4. When it finishes, confirm the visible change is gone and a signed-in user still sees their cash, positions and history (the data is untouched by a code rollback).
5. Confirm a trade, an alert check (wait 5 minutes) and a chat message still work.
6. If a deploy itself fails midway, CloudFormation rolls back by itself; check the stack status is `UPDATE_ROLLBACK_COMPLETE` and the site still answers.

**B. Switch back to Vercel (DNS or link change).** Because accounts and balances are not shared between the two, switching back means users land on the old data. Rehearse: confirm the Vercel deployment is still the commit named in the checklist baseline, that its environment variables are intact, and that it loads. Decide in advance who changes what (the link given to users, or DNS if a domain is used) and how long it takes.

**C. Data.** Turn on point-in-time recovery (finding 3), then rehearse once on dev: note the time, delete one test user's trade through the console, restore the table to a new table at the noted time, and confirm the item is back. Without this, there is no data rollback.

| Rehearsal | Date | Time taken | Worked? | Notes |
|---|---|---|---|---|
| A. Code rollback | 17 Dec 2026 | 4.5 min back, 3.6 min forward | Yes | Deployed the previous commit (06fb811) by hand from a tag; trade logs showed the old metric unit and 32 security checks passed; redeployed `main` and the trade and jobs code hashes matched the originals; 34 of 34 checks passed |
| B. Switch to Vercel | 17 Dec 2026 | n/a | Partly | https://tradersage.vercel.app and its login page answer 200. Not checked: its commit and environment variables, and who changes the link |
| C. Table restore | 17 Dec 2026 | 4 min 45 s for the restore | Yes | Point-in-time recovery on for all 16 tables. Deleted a test user's ledger row at 06:44:46 UTC, restored `ledger` to a new table at that time, found the row, copied it back into the live table, then deleted the copy and the test user. The latest restorable time runs about 5 minutes behind real time |

## 7. Slow routes and the 29 second limit

Timed on dev, 17 Dec 2026, AI off: `/api/ideas` for every market 0.2 to 1.9 s, `/api/scenario` for all six scenarios about 0.25 s, `/api/scenario/history` 0.1 s, `/api/forecast` 0.1 s. All well under API Gateway's 29 s. Chat needs a signed-in user and is timed once Bedrock is on.
