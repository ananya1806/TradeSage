# TradeSage

A virtual stock trading simulator built as serverless, event-driven microservices on AWS. Trade stocks, crypto, forex and commodities from 13 markets at live prices with virtual money, and learn from risk analytics, an AI coach, trade ideas and replays of real market crises.

**Live site:** https://d1hvt0m8xjlhkr.cloudfront.net

## Highlights: what makes TradeSage different

> **Exactly-once trading.** Every order carries a request id, and each trade is one conditional DynamoDB transaction. A double click or retry can never trade twice, and no account can overspend: proven with 600 duplicate requests on the live system, 0 overspend.

> **A personal AI coach and analyst.** Amazon Bedrock (Nova Pro) answers from the user's own trades and positions, explains any symbol with statistics, scenarios and news, and falls back to rule-based text if the model is unavailable.

> **Market time-travel.** Trade real crises day by day (COVID 2020, the 2008 financial crisis, the dot-com bust, the 2021 rally, the 2022 bear market, India 2020) and get scored against the index.

> **A risk-adjusted leaderboard.** Ranked by Sharpe ratio, not raw profit, so a lucky all-in bet does not win.

> **Alerts that work while you are away.** EventBridge checks price alerts every 5 minutes and SES emails them, even when nobody has the site open.

> **One account, every market.** 13 markets (stocks, ETFs, crypto, forex, commodities) in 12 account currencies with live exchange rates and live price streaming.

> **Write your own indicators.** A small, safe scripting language to build indicators and backtest strategies against years of history.

## Architecture

![TradeSage architecture](docs/architecture.png)

| Layer | AWS service | Role |
| --- | --- | --- |
| Edge | CloudFront + WAF | HTTPS entry point; static files from a private S3 bucket; rate limit of 2,000 requests per IP per 5 minutes |
| API | API Gateway (REST) | Throttle 50 req/s (burst 100); Cognito authorizer on `POST /v1/trade` |
| Compute | Lambda x3 | **web** (Next.js app via the Lambda Web Adapter), **trade** (buy/sell), **jobs** (alerts and order sweeps) |
| Data | DynamoDB | 16 on-demand tables, conditional transactions, sparse indexes, TTL, point-in-time recovery |
| Identity | Cognito | Sign-up, email verification, sign-in, admin group |
| AI | Bedrock | Amazon Nova Pro through the Converse API, authorised by IAM (no API key) |
| Scheduling | EventBridge | Alerts every 5 minutes; order sweep on weekday evenings |
| Email | SES | Price-alert emails |
| Operations | CloudWatch, SNS, SSM, IAM | Logs, custom metrics, 8 alarms, dashboard; secrets in SSM; least-privilege roles |
| Delivery | SAM / CloudFormation + GitHub Actions | Infrastructure as code; deploys through OIDC with no stored AWS keys |

A trade: the client sends an order with a request id, the trade function checks the id, gets a price at most 10 seconds old through the shared quote cache, and writes the trade, ledger entry, position, wallet and idempotency record in one `TransactWriteItems` call that succeeds only if the wallet version is unchanged and funds are sufficient.

## Features

- **Trading:** market, limit, stop and bracket orders; after-market orders; fractional quantities; 12 account currencies with live exchange rates.
- **Markets:** 13 markets plus indices, live price streaming, heatmap, gainers and losers, screener, global symbol search, watchlist.
- **Analysis:** charts with 21 indicators, custom indicator scripting, company financials and valuation, options analysis, AI analyst view.
- **Learning:** portfolio risk (return, Sharpe, drawdown, beta, diversification), AI coach and chat assistant, trade ideas, AI predictions scored against outcomes, market time-travel, strategy backtester, leaderboard.
- **Alerts and records:** price alerts in the app and by email; trade history, cash ledger and CSV export.
- **Admin:** console to credit, refill, disable and delete users.

## Results (measured on the deployed system)

| Measure | Result |
| --- | --- |
| Overspend in a load test (20 users, 600 requests, every order sent twice) | 0 |
| Duplicates that traded twice | 0 |
| Trade latency at 40 requests/s | p50 87 ms, p95 175 ms, p99 258 ms |
| Security checks against the live site | 34 / 34 passed |
| AI assistant answer | under 8 s |
| Code rollback / table restore | 4.5 min / under 5 min |
| Automated tests | 200+ on every push |

## Repository layout

| Path | Contents |
| --- | --- |
| `src/app` | Next.js pages and API routes |
| `src/lib` | Trading engine, orders, alerts, market data, analytics, AI |
| `src/db` | DynamoDB table definitions and data helpers |
| `src/trade` | Trade Lambda |
| `src/jobs` | Scheduled jobs Lambda |
| `infra` | SAM templates (`template.yaml`, `auth.yaml`, `ci.yaml`) and deploy scripts |
| `scripts` | Table creation, seed, load test, security check |
| `.github/workflows` | CI and deploy pipelines |

## Run locally

Requirements: Node.js 22, Java 17+ (for DynamoDB Local).

```bash
npm ci
cp .env.example .env.local   # then fill in the values
```

Start DynamoDB Local on port 8000, then:

```bash
npm run db:tables   # create the 16 tables locally
npm run dev         # http://localhost:3000
```

## Test

```bash
npm run lint   # type-check
npm test       # unit and data tests (needs DynamoDB Local on port 8000)
```

Against a deployed stack:

```bash
npm run security:check -- --site https://<cloudfront-domain>
npm run load:test -- --url https://<cloudfront-domain>/v1/trade
```

## Deploy

Every push to `main` runs CI (type-check, tests, build). When it passes, the deploy workflow assumes an AWS role through GitHub OIDC and runs `infra/deploy.sh dev`, which deploys the SAM stack with `sam deploy`.

## Team

| Member | Role |
| --- | --- |
| Ananya Singh | Cloud infrastructure and data |
| Harshal Pimpalshende | Application core |
| Praneeth Hebbar Koni | Backend services and AI |
| Kavya Mukewar | Documentation and testing |

All four members wrote the proposal and designed the architecture together.
