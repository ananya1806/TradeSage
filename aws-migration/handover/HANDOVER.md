# TradeSage on AWS: handover

Read this first if you are picking up the project. Last updated 15 Dec 2026. Phase 1 (A1 to A6), B1 (DynamoDB) and B2 (Cognito sign-in) are built; open items are listed below.

## Where things stand

| Area | State |
|---|---|
| Repository | `github.com/ananya1806/TradeSage` (private), branch `main` |
| Old repository | `noobacker/Virtual-Stock-Trading-Simulator`: **reference only, never commit to it** |
| Live reference | https://tradersage.vercel.app, still the working product |
| AWS | Region `us-east-1`. **Stack `tradesage-dev` is running** (Lambda, API Gateway, S3, CloudFront, WAF rate rule of 2000 requests per IP per 5 minutes; about $7/month while it exists; 14 DynamoDB tables, pay per request), plus artifacts bucket `tradesage-artifacts-<account>` |
| Dev URL | https://d1hvt0m8xjlhkr.cloudfront.net (changes if the stack is recreated) |
| Deployment target | AWS only. Vercel stays as the reference and fallback until parity is proven |
| Migration | Phase 1, B1 and B2 built and deployed. Data lives in DynamoDB; sign-up, email verification and passwords are in Cognito. Trade idempotency is built (optional `requestId` on `executeTrade`, `idempotency` table, one-day TTL). The shared quote cache is built (`quote-cache` table, 90 second window, CloudWatch metrics). The trade Lambda, Bedrock AI, the scheduled jobs and alert emails are built and deployed to dev (17 Dec 2026). AI and alert emails stay off until `BEDROCK_MODEL_ID` and `ALERT_FROM_EMAIL` are set |

## Proven so far
- Yahoo data loads from Lambda: 354 of 354 requests succeeded in a short test.
- The app runs on Lambda behind API Gateway and CloudFront without a rewrite.
- On the dev URL: landing, login and sign-up pages, quotes, candles and search work; protected pages redirect; static files load from S3 and direct S3 access is denied.
- WAF blocks an IP after a 2600-request burst (403). API throttling returns 429 under bursts.
- A push to `main` runs CI and then deploys to `dev` from GitHub using OIDC; a real Cognito token was verified by `src/lib/cognito.ts`.
- Type check, 155 tests and build pass. The data tests run against DynamoDB Local, including 20 parallel buys and 10 parallel sells with no overspend or oversell, and 12 parallel identical requests that trade exactly once.
- Against the real dev tables (15 Dec 2026): register, login, wrong-password refusal, a live BTC-USD buy, two parallel buys reconciling exactly, full sell, portfolio summary, account reset and user deletion all worked; the test user was deleted.
- `/api/health` reads DynamoDB through the Lambda role and returns ok.
- Cognito sign-in against the real pool (15 Dec 2026): first sign-in opened the wallet with $100,000 once, wrong and old passwords were refused, password change, disable and re-enable worked, a tampered ID token was rejected, and the deleted user could no longer sign in. The test user was created without sending email and then deleted.

**Not tested:** sign-up with a real inbox and the signed-in pages in a browser on the AWS URL (sign up there and click through the parity checklist); sustained load.

## Set up your machine
1. Get added to the GitHub repository by its owner.
2. Get your **own** IAM user with MFA in the AWS account. Never share keys, never use root.
3. Install tools:

```bash
brew install git node awscli aws-sam-cli
```

4. Sign in:

```bash
aws login --profile tradesage-dev
```

5. For tests: Java, plus DynamoDB Local unzipped so that `DynamoDBLocal.jar` sits in `../dynamodb-local/app` next to the repository (download `dynamodb_local_latest.zip` from AWS's DynamoDB Local page and check its `.sha256`). Or set `DYNAMODB_LOCAL_DIR` to another folder, or `DYNAMODB_ENDPOINT` to a running instance. CI uses the `amazon/dynamodb-local` container.

6. Check everything (read-only), from this `handover/scripts` folder:

```bash
AWS_PROFILE=tradesage-dev bash check-setup.sh
```

## Deploy or remove the dev stack
From the repository root (builds the app, deploys, uploads static files; takes several minutes the first time):

```bash
AWS_PROFILE=tradesage-dev bash infra/deploy.sh dev
```

```bash
AWS_PROFILE=tradesage-dev bash infra/teardown.sh dev
```

The signing secret is kept in AWS Parameter Store as `/tradesage/dev/auth-secret` (created on the first deploy), not in the repo or on a laptop. Your IAM user needs permission for CloudFormation, Lambda, API Gateway, S3, CloudFront, WAF, SNS, CloudWatch, Logs, SSM, Cognito and IAM roles named `tradesage-*`. The artifacts bucket is not removed by teardown.

**Teardown deletes the DynamoDB tables and all their data.**

## Run locally
Start DynamoDB Local (`java -Djava.library.path=./DynamoDBLocal_lib -jar DynamoDBLocal.jar -sharedDb` in its folder), copy `.env.example` to `.env.local`, then `npm run db:tables`, optionally `npm run db:seed` for an admin, and `npm run dev`.

## How sign-in works (B2)
- **Sign-up:** `/register` calls Cognito `SignUp`. Cognito checks the password rule (10 characters, the same as before) and emails a code. The app creates the user item (id = Cognito `sub`) with the chosen currency, but no wallet yet.
- **Verify:** `/verify` takes the code (`ConfirmSignUp`); "Send a new code" calls `ResendConfirmationCode`. The address waiting for verification is kept in a short-lived httpOnly cookie, never in the URL.
- **Log in:** `USER_PASSWORD_AUTH` returns tokens; the ID token is verified (`src/lib/cognito.ts`). The first sign-in opens the wallet with the welcome credits in the chosen currency. The `admin` group becomes the app's admin role at each sign-in. The app then issues its own 7-day session cookie (signed with `AUTH_SECRET`), so pages never need to refresh Cognito tokens. Disabled users are refused on every request.
- **Password change:** checked by signing in with the current password, then Cognito `ChangePassword`.
- **Admin console:** disable, enable and delete act on both Cognito and DynamoDB.
- **First admin:** `ADMIN_EMAIL=... ADMIN_PASSWORD=... COGNITO_USER_POOL_ID=... COGNITO_CLIENT_ID=... npm run db:seed` creates a confirmed Cognito user in the `admin` group; log in once to open the account.
- **Existing Vercel users are not migrated.** The AWS version starts with no accounts. Migrating them would need a Cognito migration trigger; decide if that data matters.
- Cognito's built-in sender allows about 50 emails a day until SES production access is granted.

## Running AWS resources (us-east-1)
| Stack / item | What it holds | Delete with |
|---|---|---|
| `tradesage-dev` | Lambda, API Gateway, S3 static bucket, CloudFront, WAF rate rule (about $7/month), 16 DynamoDB tables `tradesage-dev-*` (point-in-time recovery on, 35 days), trade and jobs functions, two EventBridge schedules, log groups, SNS topic, 8 alarms, dashboard `tradesage-dev` | `infra/teardown.sh dev` (deletes the data too) |
| `tradesage-ci` | GitHub OIDC provider and role `tradesage-github-deploy` (no stored keys) | `aws cloudformation delete-stack --stack-name tradesage-ci` |
| `tradesage-auth-dev` | Cognito user pool `tradesage-dev`, app client, `admin` group. Pool is retained if the stack is deleted | delete the stack, then the pool by hand |
| `tradesage-artifacts-<account>` | Deployment packages | empty and delete the bucket |
| SSM `/tradesage/dev/auth-secret` | Session-signing secret used by the deploy | `aws ssm delete-parameter` |

GitHub repository variable `AWS_DEPLOY_ROLE_ARN` points the deploy workflow at the role. Pushing to `main` runs CI, and when CI passes `.github/workflows/deploy.yml` deploys to `dev`.

## Shared quote cache and metrics (B3)
- `getQuote` looks in instance memory (4 s), then the `quote-cache` table shared by every Lambda instance, then the price feed. A real quote up to 90 seconds old is reused; each live fetch is written back. Simulated and stale fallback prices are never shared. Any error or anything slower than 800 ms counts as a miss, so the cache cannot block a quote.
- It switches on when `TABLE_PREFIX` is set. Settings: `QUOTE_CACHE=off` disables it, `QUOTE_CACHE_MAX_AGE_SECONDS` changes the window (default 90, from the architecture document).
- Metrics are written as CloudWatch Embedded Metric Format lines, only on Lambda (or with `EMF_METRICS=on`), namespace `TradeSage`: `QuoteLocalHit`, `QuoteSharedHit`, `QuoteSharedMiss`, `QuoteSharedError`, `QuoteUpstreamFetch`. The feed-call reduction is `1 - QuoteUpstreamFetch / (QuoteLocalHit + QuoteSharedHit + QuoteSharedMiss)`. Nothing on the dashboard shows them yet.
- Announced change: displayed and traded prices can now be up to 90 seconds old, where before they were at most about 4 seconds old.

## Order form request id (B3)
- The order ticket sends a `requestId` (a fresh UUID per intended order, replaced after each successful order). A double click or a retry resends the same id, so the order is placed once and the repeat shows "already placed".
- Covers market orders that fill immediately. Limit, stop and after-market orders are not covered yet; they are stored as working orders and a repeat would create a second one.

## Trade function (B3)
- `src/trade/` is a separate Lambda (`tradesage-<stage>-trade`, 512 MB, 25 s) bundled with esbuild by `infra/deploy.sh`. It has its own log group, three alarms (errors, throttles, p95 over 3 s) and dashboard panels.
- Two ways in. (1) `POST /v1/trade` on the same API Gateway, behind a Cognito authorizer (send the ID token in `Authorization`); the user is the token's `sub` and the body's user is ignored. (2) A direct invoke from the web function, which passes the user id it read from the signed session cookie. Only the web function's role may invoke it. The browser never holds a Cognito token.
- Body: `{ "symbol": "AAPL", "side": "buy", "quantity": 2, "requestId": "<8 to 64 letters, digits, _ or ->" }`. Statuses: 200 filled (also for a repeated `requestId`, which returns the first result), 400 bad request, 401 no verified user, 403 disabled, 404 no account or symbol, 409 `requestId` reused for a different order or account changed during the trade, 422 refused (funds, shares, closed market, limits).
- The web app calls it through `src/lib/tradeClient.ts` when `TRADE_FUNCTION_NAME` is set; without it (local, tests) the same code runs in-process.
- Metrics: `TradeFilled`, `TradeReplayed`, `TradeRejected` (by code), `TradeFailed`, `TradeLatencyMs`.
- Deployed to dev on 17 Dec 2026. The security check and load test below ran against it.

## Load test (B3)
- `npm run load:test -- --url <TradeUrl output> [--users 20] [--fills 5] [--concurrency 50] [--symbol BTC-USD] [--qty 0.001] [--keep]` (script: `scripts/load-test.ts`). Set `TABLE_PREFIX=tradesage-dev`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` (outputs of the auth stack) and your own non-root AWS profile. It refuses to run unless `TABLE_PREFIX` contains `dev`.
- It creates throwaway users in the real pool with cash for about `--fills` orders, sends each of them three times as many orders as they can afford, and sends every order twice with the same request id, all at `POST /v1/trade` with real ID tokens. Then it reads every account back from DynamoDB and checks: cash never below zero, cash equals the ledger total, stored trades equal what the API reported, ledger buys equal trades, shares held equal shares bought. It prints latency (p50, p95, p99, max), throughput, status codes, and exits 1 on any problem or any 429, 5xx or timeout.
- Uses BTC-USD because the market is open around the clock. Test users are deleted afterwards unless `--keep`.
- Run it only after the Lambda concurrency limit has been raised (10 is too low and will show as 429s). First run on dev, 17 Dec 2026, 20 users, 600 requests: at `--concurrency 4` (40 requests per second) PASS, p50 87 ms, p95 175 ms, p99 258 ms, 100 trades filled, 0 errors, 0 overspend. At the default `--concurrency 50` (210 requests per second) there was also 0 overspend, but 239 requests got 429 from the API Gateway throttle (50 per second, burst 100), so keep the rate under that limit or raise `ApiRateLimit`.
- The checking logic (`src/trade/loadtest.ts`) has its own tests.

## AI on Bedrock, scheduled jobs and alert emails (B4)
- **AI:** `src/lib/llm.ts` is the only place that calls a model: Amazon Bedrock, Converse API, authorised by the web function's IAM role (no key). Analysis, coach summary, chat, indicator drafting and the horizon narrative all go through it and keep their rule-based fallback. Groq is gone (`GROQ_*` settings are no longer read). Any failure (no model set, access not enabled, throttled, timeout, reply that is not JSON) returns to the fallback and shows up as `AiFailure`, `AiEmpty` or `AiBadJson` metrics.
- **Switching it on:** AI stays off (rule-based text) until a model is set. Enable a model in the Bedrock console (us-east-1), then set the GitHub repository variable `BEDROCK_MODEL_ID` (model id or inference profile) and deploy. The deploy takes it from `BEDROCK_MODEL_ID` in the environment, and CI passes `vars.BEDROCK_MODEL_ID`; a deploy without it resets the setting to empty.
- **Wording changes:** the model is different from before, so AI wording differs. Output shape, daily per-user quotas and the fallback are unchanged. Compare a few answers by eye during B5.
- **Jobs:** `src/jobs/` is a function (`tradesage-<stage>-jobs`) started by EventBridge. `sweep` runs weekdays 21:30 UTC (the old Vercel cron: fills crossed orders, resolves predictions). `alerts` runs every 5 minutes: it reads which symbols have active alerts, gets prices through the shared quote cache, fires the alerts, and emails each owner once. Alert emails no longer depend on someone having the site open. An alarm fires on 3 or more job errors in 15 minutes.
- **Alert email:** sent through SES from `ALERT_FROM_EMAIL` (repository variable of the same name). Empty means no emails and in-app alerts only. Needs the sender verified in SES; while SES is in sandbox it can only send to verified addresses, so request production access. A failed email never undoes the alert (`AlertEmailFailed` metric).
- The old `/api/cron/sweep` route and `vercel.json` are left in place for the Oracle host; on AWS the route answers 401 because `CRON_SECRET` is not set.
- Not changed: open orders still match only when someone is browsing or at the daily sweep, as before.
- Deployed to dev on 17 Dec 2026. The alerts job runs every 5 minutes; a crossed test alert fired on its own after 189 s with nobody on the site. The email part is untested until `ALERT_FROM_EMAIL` is set.

## Final testing (B5)
See `aws-migration/05-b5-testing-and-rollback.md`. Audit defects 1 to 4 are fixed and tested; 5 was fixed in B3; 6 goes away with Cognito. Announced behaviour changes: trades are refused (not filled) when the price is simulated or older than 90 s or a cross-currency trade has only an approximate rate; orders return to `open` after a data outage; orders fill atomically with their trade. `npm run security:check` runs the security checks against the deployed site. The parity checklist has no ticks yet because it needs both live sites; the document maps each area to the CI tests and lists what needs a click-through. Security check, load test, alert job and code rollback have been run on dev; results are in that document.

## Permissions for a developer in the shared account
`infra/developer-policy.json` is a customer-managed policy for a person who deploys by hand: read access, the same deploy rights as the GitHub role (CloudFormation on `tradesage-*` stacks, Lambda, API Gateway, CloudFront, WAF, Cognito, DynamoDB, EventBridge rules named `tradesage-*`, roles named `tradesage-*`, the signing secret under `/tradesage/`), SES identity setup, Bedrock model access and quota requests. Attach it to an IAM user with MFA; not root, and no shared keys.
- The GitHub deploy role (`infra/ci.yaml`) gained EventBridge rule permissions for the new scheduled jobs. That one-time stack must be updated by an admin before the next deploy, or the stack update fails when it creates the schedules.
- `infra/deploy.sh` applies changes without asking (`--no-confirm-changeset`). To read the change set first, run `sam deploy` with `--confirm-changeset` or create and inspect a change set in the CloudFormation console.

## Open items before handover
- **Alarm email:** deploy once with `ALERT_EMAIL=you@example.com` (or set the repository variable `ALERT_EMAIL`), then click the confirmation link SNS sends. Until then alarms have no recipient. Test it with `aws cloudwatch set-alarm-state --alarm-name tradesage-dev-lambda-errors --state-value ALARM --state-reason test`.
- **SES:** verify a sender address in the SES console and submit the production-access request (needs a person, takes AWS about a day). Cognito uses its built-in sender, about 50 emails a day, until then.
- **Sign-up with a real inbox:** create an account in the Cognito pool (console or `aws cognito-idp sign-up`), confirm the emailed code, log in. A token for an admin-group test user was already verified by `src/lib/cognito.ts`; the test user was deleted.
- **Lambda concurrency:** raised from 10 to 1000 (requested 6 Dec 2026, approved by AWS). Check the current value with `aws lambda get-account-settings --query AccountLimit.ConcurrentExecutions`.
- The 330 server errors seen in the first burst test were only partly explained by that limit; re-test after the increase.

## Traps already hit
- The deployment zip drops empty folders (this broke the old embedded database).
- The Lambda Node.js runtime has no `tar`.
- A readiness check that queries the database can stop the app from ever becoming ready; the trial uses a TCP check.
- Next.js server actions need `allowedOrigins` for the CloudFront domain.
- Next.js 16.4.2 (in the repo and on Vercel) has published advisories; update it.
- DynamoDB reserved words (`status`, `key`, `owner`, `action` and others) must go through attribute-name placeholders in expressions.
- Account reset and user deletion are batched, not one transaction (DynamoDB caps transactions at 100 items); running a stopped reset again finishes it.
- AWS CLI profile names differ per machine. The first owner uses `default`.

## Next steps
Person A did phase 1, B1 and B2, then handed over. Person B does B3, B4 and B5.
- **A1 Foundation:** done. **A2 web stack:** done and checked (public pages, quotes, candles, search, static files; direct S3 access denied).
- **A3** security edge: WAF rate rule deployed and proven (403 after a 2600-request burst); API throttle works; Lambda concurrency was 10 and has since been raised to 1000. **A4** deploy workflow, alarms and dashboard are built; **A5** Cognito pool, admin group and tested token check are built (not wired into the app); **A6** this handover.
- **B1** DynamoDB (A): built, deployed and checked. **B2** Cognito in the app (A): built, deployed and checked (see How sign-in works).
- **For B:** **B3** trading, **B4** Bedrock, schedules and email, **B5** parity testing.

In the repository this file lives in `aws-migration/handover/`. Details: `../01-existing-system-audit.md`, `../02-target-architecture.md`, `../03-roadmap-two-person-plan.md`, `../04-feature-parity-checklist.md`.

## Open questions
- Deadline.
- Names of the two people (A built phase 1, B1 and B2; B does B3 to B5).
- Final approval of decisions D1 to D7 in the architecture document.
- Should a trade use a fresher price than the 90 second window (for example 10 seconds) while pages keep 90? Set by `QUOTE_CACHE_MAX_AGE_SECONDS` today for both.

## Handing over (do this each time)
- [ ] Commit and push finished work; note any unfinished branch.
- [ ] Update "Where things stand" above.
- [ ] List every AWS resource still running, or delete it.
- [ ] Confirm the other person can run `check-setup.sh` successfully.
- [ ] Send no passwords or keys.
