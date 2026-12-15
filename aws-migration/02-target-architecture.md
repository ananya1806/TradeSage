# TradeSage: AWS target architecture

## 1. The conflict to resolve first

The submitted diagram assumes a static React app. The real app is server-rendered Next.js on Postgres. Following the diagram literally means rewriting 25 pages and 27 server actions into a client app plus REST API. That breaks the "do not rewrite working code" rule and is too much for two people.

## 2. Decisions that need your approval

| ID | Decision | Recommendation | Alternative and its cost |
|---|---|---|---|
| D1 | Hosting Next.js | Run it **in Lambda** using AWS Lambda Web Adapter; static assets in S3; CloudFront in front | Rewrite as SPA: matches diagram exactly, much more work |
| D2 | Database | **DynamoDB**, as submitted | RDS/Aurora Postgres: little code change, but contradicts the submission, and Lambda in a VPC needs a NAT Gateway (billed hourly) to reach Yahoo |
| D3 | Login | **Cognito** | Keep custom auth: no work, but drops a core AWS service |
| D4 | Market data | **Keep Yahoo**, add a DynamoDB cache | Finnhub/Alpha Vantage: free tiers cover fewer markets, so features would be lost |
| D5 | AI | **Bedrock**, a small low-cost model, keep the rule-based fallback | Keep Groq: not AWS |
| D6 | IaC and CI/CD | **SAM + GitHub Actions** (CI already works; deploy with OIDC, no stored AWS keys) | CodePipeline: matches diagram, extra setup |
| D7 | SQS | **Skip** at this scale | Add if the matcher outgrows one invocation |

Deviations from the submitted document if you accept these: server rendering exists (D1), Yahoo replaces Finnhub (D4), and CodePipeline may be replaced (D6). Tell your instructor, and present them as findings from the audit.

## 3. Target architecture

```mermaid
flowchart LR
  U[Browser]
  R53[Route 53<br/>optional domain] --> CF[CloudFront + WAF + ACM]
  U -->|1| CF
  CF -->|2 static files| S3W[(S3 private bucket)]
  CF -->|3 pages and /api| APIG[API Gateway REST]
  U -->|4 sign up, sign in| COG[Cognito] --> SES[SES]
  APIG -->|5 default route| WEB[Lambda: Next.js web app]
  APIG -->|6 POST /trade, Cognito authorizer| TR[Lambda: Trade Executor]
  WEB --> DDB[(DynamoDB)]
  TR -->|7 TransactWriteItems| DDB
  WEB -->|8| BR[Bedrock]
  WEB --> S3D[(S3 scenario data)]
  EB[EventBridge Scheduler] -->|9| JOBS[Lambdas: Quote Refresher, Order+Alert Matcher,<br/>Prediction Resolver, Nightly Analytics]
  JOBS --> DDB
  JOBS --> SES
  WEB --> Y[Yahoo Finance]
  TR --> Y
  JOBS --> Y
  U -->|10 live ticks| Y
  CW[CloudWatch] -->|11 alarms| SNS[SNS to team email]
  BUD[AWS Budgets] --> SNS
```

1. All site traffic enters through CloudFront over HTTPS; WAF applies a rate-based rule.
2. `/_next/static/*` and public files come from S3 through Origin Access Control.
3. Everything else is forwarded to API Gateway.
4. The app talks to Cognito for sign-up and sign-in; Cognito sends verification mail through SES.
5. A catch-all route invokes the web Lambda, which verifies the Cognito token held in an httpOnly cookie.
6. Trades take a dedicated route protected by a Cognito authorizer, matching your sequence diagram.
7. Cash, holding, order status, trade record and idempotency key are written atomically.
8. AI features call Bedrock with an IAM role; no API key.
9. Schedules invoke background functions directly.
10. Live ticks still go from Yahoo to the browser.
11. Alarms and budget notices email the team.

Arrows into CloudWatch logs are omitted; every Lambda writes logs and metrics. IAM gives each function its own role. KMS encrypts DynamoDB, S3 and secrets. Secrets Manager is needed only if a real secret remains (for example a logo token or a backup data-provider key); do not store dummy secrets to justify the service.

**Open design point for D1 and D3:** page requests carry cookies, not `Authorization` headers, so a Cognito authorizer cannot sit on the catch-all route. The web Lambda validates tokens itself. The trade route needs the token sent as a header, so we must choose how the browser obtains it without weakening the cookie protection. We settle this in the auth stage.

**Why not one Lambda per responsibility everywhere?** The web app stays as one function because splitting it means rewriting it. Separate functions go where they differ in trigger, permissions or failure impact: trading and the scheduled jobs. AI can be split out later if its timeouts need different settings.

## 4. Trade sequence (target)

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API Gateway
  participant C as Cognito
  participant L as Trade Lambda
  participant D as DynamoDB
  participant Y as Yahoo
  B->>A: POST /trade (symbol, side, qty, requestId) + JWT
  A->>C: authorizer checks token against user pool
  A->>L: invoke with verified user ID
  L->>D: read QuoteCache, portfolio, holding
  alt quote older than 90 s
    L->>Y: fetch one symbol
    L->>D: update QuoteCache
  end
  L->>L: reject if quote or FX is not live, or market closed
  L->>D: TransactWriteItems with conditions
  alt condition fails
    D-->>L: cancelled (no funds, version changed, duplicate requestId)
    L-->>B: clear error, nothing changed
  else success
    D-->>L: committed
    L-->>B: new balance and position
  end
  L->>L: emit latency, error and cache-hit metrics
```

## 5. DynamoDB design (built in B1)

Defined in `src/db/tables.ts` and `infra/template.yaml` (a test keeps them identical). All tables are pay per request and encrypted. Names are `tradesage-<stage>-<table>`.

| Table | Partition key / sort key | Index | Replaces |
|---|---|---|---|
| users | `id` | none | `users` and `accounts`: profile, password hash, cash, currency, `version`, `positionCount`, `tradeCount`, `currencyEpoch` |
| emails | `email` | none | the unique constraint on `users.email` |
| positions | `userId` / `symbol` | none | `positions` |
| trades | `userId` / `<ISO time>#<id>` | none | `trades` |
| ledger | `userId` / `<ISO time>#<id>` | none | `cash_ledger` |
| orders | `userId` / `id` | sparse `open-by-symbol` (`openSymbol`, `createdAt`) | `orders` |
| alerts | `userId` / `id` | sparse `active-by-symbol` (`activeSymbol`, `createdAt`) | `alerts` |
| watchlist | `userId` / `symbol` | none | `watchlist` |
| indicators | `userId` / `id` | none | `custom_indicators` |
| predictions | `userId` / `id` | sparse `pending-by-due` (`pending`, `resolveAt`) | `predictions` |
| scenarios | `userId` / `id` | `by-scenario` (`scenario`, `returnPct`) | `scenario_results` |
| activity | `owner` / `<ISO time>#<id>` | `feed` (`feed`, `sk`) | `activity_log` |
| settings | `key` | none | `settings` |
| login-attempts | `key` / `<ISO time>#<id>` | none, TTL `expiresAt` | `login_attempts` |

**How a trade stays safe without row locks:** the user item carries a `version`. A trade reads the user item and position, then writes cash, position, trade, ledger entry and audit entry in one `TransactWriteItems` call, conditional on the version being unchanged. A concurrent trade bumps the version, so the loser retries on fresh data (up to 40 times with a short random wait). The existing tests for 20 parallel buys and 10 parallel sells pass.

**Sparse indexes:** an order has `openSymbol` only while open, an alert has `activeSymbol` only while active, a prediction has `pending` only until resolved. The index therefore holds exactly the items the matcher and the sweep need.

**Scans:** only the admin console, leaderboard, time-travel summaries and platform-wide prediction accuracy scan tables. That is fine at course scale and would need counters or aggregates at larger scale.

**Not yet built:** QuoteCache, Counters and Idempotency tables (B3 and B4). `password_hash` and `login-attempts` disappear when Cognito is wired in (B2).

**Behaviour change:** account reset and user deletion are no longer a single transaction (DynamoDB transactions hold at most 100 items). History is deleted in batches, then the fresh balance is written in one transaction. If a reset stops part-way, running it again finishes it.

## 6. Existing versus proposed

| Concern | Today | Target |
|---|---|---|
| Hosting | Vercel functions and CDN | CloudFront, S3, API Gateway, Lambda |
| Data | Postgres, row locks | DynamoDB, conditional transactions |
| Auth | Own JWT, no email check | Cognito with email verification |
| Cache | Per-instance memory + CDN | DynamoDB QuoteCache + CloudFront |
| Jobs | One weekday cron | Several EventBridge schedules |
| AI | Groq | Bedrock |
| Alerts | In-app | In-app + SES email |
| Observability | Vercel logs | CloudWatch dashboards, alarms, SNS |
| Reproducibility | Dashboard settings | SAM template in the repo |

## 7. Risks

| Risk | Why it matters | What to do |
|---|---|---|
| Yahoo blocks or throttles AWS IP addresses | Every price depends on it; the endpoint is unofficial | Test from a throwaway Lambda in week one |
| Next.js 16 behind CloudFront and API Gateway | Server actions check request origin; binary files and headers need configuration | Deploy a skeleton before any rewrite |
| Long requests | Ideas and scenario routes allow 60 s on Vercel; API Gateway REST defaults to a 29 s integration timeout | Cache or precompute; check timeouts early |
| DynamoDB rewrite | About 113 database calls across about 40 files, plus tests | Add a repository layer and keep existing tests as the specification |
| SES sandbox | Sends only to verified addresses until production access is granted | Request early, verify demo addresses |
| Bedrock model access | May need an access or use-case step and has quotas | Check in week one |
| Per-instance memory caches | Weak on Lambda; the 90% reduction target needs a shared cache | QuoteCache plus a cache-hit metric |
| Cost | WAF, a Route 53 zone, customer-managed KMS keys and secrets bill monthly even with no traffic; free-tier terms differ by account age | Set a budget alert first; make a full estimate before enabling WAF |

The diagram's "about $10 a month, mostly Free Tier" has not been verified. A detailed estimate is a later deliverable.
