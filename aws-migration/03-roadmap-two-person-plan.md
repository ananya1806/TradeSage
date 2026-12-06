# TradeSage: migration roadmap for two people

**Goal: full replication.** Every feature on Vercel today must work on AWS, tracked in `04-feature-parity-checklist.md`. Work happens in a new repository.

**Person A: platform and edge.** AWS account, infrastructure, hosting, login, delivery, monitoring.
**Person B: data and domain.** DynamoDB, trading, jobs, market data, AI, correctness tests.

Put names against A and B. If one of you knows the codebase better, that person should be B.

## 1. Week-one checks (before any rewrite)

| Check | Owner | Pass when |
|---|---|---|
| Next.js 16 runs in Lambda behind API Gateway and CloudFront | A | Landing page loads and one server action succeeds |
| Yahoo reachable from Lambda in us-east-1 | B | 100 mixed-market requests succeed at the app's normal rate, including fundamentals |
| Bedrock model access | B | One JSON response from the chosen model |
| SES identity and production-access request | A | Request submitted, demo addresses verified |
| Baseline | both | `npm ci`, `npm run lint`, `npm test`, `npm run build` pass; screenshots of each feature on Vercel |

If the Yahoo check fails, stop and rethink market data before going further.

**Yahoo check result (5 Dec 2026): passed.** A temporary Lambda in us-east-1 ran 118 requests three times (100 quotes plus candles, history, search, statements, fundamentals, news and SEC); all 354 succeeded. The function, role and logs were then deleted. This was a short test, not a sustained load test.

## 2. Stages

| # | Stage | A | B | Needs | Done when |
|---|---|---|---|---|---|
| 1 | Repo and baseline | New repository, teammate access | Walk the parity checklist on Vercel | none | Baseline recorded |
| 2 | AWS foundation | IAM users with MFA, region, budget alerts, SAM skeleton | Local DynamoDB for tests | 1 | Empty stack deploys; budget email received |
| 3 | Data layer | S3 buckets, table definitions in SAM (reviewed with B) | Repository layer; port wallet, portfolio, watchlist, alerts | 2 | Ported tests pass locally |
| 4 | Authentication | Cognito pool, `admin` group, sign-up/verify/login screens, token checks | User-record creation and welcome grant after confirmation | 2, 3 | New user verifies email, logs in, sees balance |
| 5 | Backend and trading | Web Lambda packaging, per-function IAM roles | Trade Executor with transactions; orders (defect fixes come after parity) | 3, 4 | Concurrency test shows zero overspend or oversell |
| 6 | API Gateway | Routes, authorizer, throttling, CORS, timeouts | Order ticket calls `/trade` | 4, 5 | Trade without a valid token is refused |
| 7 | Market data and AI | IAM for Bedrock, alarms on errors | QuoteCache, Bedrock swap in `ai.ts`, scenario data to S3 | 5 | All AI features work and fall back cleanly |
| 8 | Frontend delivery | Static assets to S3, cache invalidation | Regression pass over all pages | 6 | Full feature checklist passes on the AWS URL |
| 9 | Edge and security | CloudFront, ACM, optional domain, WAF | Security tests, user isolation tests | 8 | HTTPS works; direct S3 access denied |
| 10 | Jobs and monitoring | Dashboards, alarms, SNS | EventBridge schedules, email alerts | 5, 7 | Scheduled order fills; alarm email received |
| 11 | CI/CD | GitHub Actions deploy with OIDC | Seed and data-import scripts | 2 onward (start early) | Clean deploy from a merge |
| 12 | Test and cut over | Load test, rollback rehearsal | End-to-end tests, comparison with Vercel | all | Targets met; Vercel kept as fallback |

A basic pipeline from stage 11 should exist as soon as stage 2 is done, so neither of you deploys by hand for long.

```mermaid
flowchart LR
  S1[1 Baseline] --> S2[2 Foundation]
  S2 --> S3[3 Data]
  S2 --> S11[11 CI/CD]
  S3 --> S4[4 Auth]
  S4 --> S5[5 Backend]
  S5 --> S6[6 API] --> S8[8 Frontend] --> S9[9 Edge]
  S5 --> S7[7 Data and AI] --> S10[10 Jobs and monitoring]
  S9 --> S12[12 Cut over]
  S10 --> S12
  S11 --> S12
```

## 3. Rough timing

| Block | Stages | Effort per person (estimate) |
|---|---|---|
| Checks and foundation | 1-2 | 2-3 days |
| Data and auth | 3-4 | 4-6 days |
| Backend, API, AI | 5-7 | 5-7 days |
| Delivery, jobs, CI/CD | 8-11 | 3-4 days |
| Testing, report, slides, demo | 12 | 4-5 days |

That is about 3 to 4 weeks of steady work each. These are estimates, not measurements.

**If you have less than about two weeks** (all features still ship; only the AWS re-platforming is reduced): do stages 1, 2, 5 (hosting), 8, 9, 4, 7 (Bedrock only) and 10, and keep the current Postgres for now. Move only trading to DynamoDB if time remains, and then move *all* data that a trade touches together. Never split one trade across two databases. Describe any AWS service not yet adopted as future work.

## 4. Working together
- One shared AWS account with a separate IAM identity each; no shared root login.
- Separate SAM stacks (`dev-a`, `dev-b`) and one `prod` stack. Delete idle stacks.
- Short branches off `main`; the other person reviews every pull request.
- Agree the repository-layer function signatures before stage 3 so A and B are not blocked.
- After each stage, the builder explains it to the other. Both of you will be asked about everything.
- Keep a one-line-per-decision log in the repo.

## 5. Presentation split (14 slides)

| Slides | Topic | Presenter |
|---|---|---|
| 1-3 | Problem, objectives, existing features | A |
| 4-6 | Why migrate, current limits, target architecture | A |
| 7-8 | Services, authentication and security | A |
| 9-11 | Trade consistency, caching and events, AI coach | B |
| 12 | Deployment and CI/CD | A |
| 13-14 | Testing and performance, cost, trade-offs, demo | B |

In the demo, B drives the app while A shows logs, metrics and records in the console, then swap for questions.

## 6. How the three targets get measured

| Target | Measurement |
|---|---|
| Trade under 1 s at p95 | Load test `POST /trade` with at least 500 trades; CloudWatch p95 latency, with cold starts reported |
| 90%+ fewer market API calls | `cacheHit / (cacheHit + upstreamCall)` custom metrics during the load test |
| Zero overspend or oversell | 100 parallel orders against one account that can afford only some; then reconcile cash, holdings and ledger |

## 7. Questions for you

1. When are the final submission and presentation?
2. Who are the two people, given the diagram lists four members? Does the course need to be told?
3. Do you approve D1 to D7 in `02-target-architecture.md`, especially Next.js on Lambda and DynamoDB?
4. Is the instructor expecting the submitted diagram exactly, or are justified changes allowed?
5. Who owns the Vercel project and GitHub repo, and is any production user data worth keeping?
6. Which AWS account will you use, how old is it, and does it have course credits? What is your spending limit?
7. Do you have or want a domain? Without one, skip Route 53 and use the CloudFront URL.

## 8. Not yet produced
Authentication, market-data, AI and CI/CD diagrams, the AWS resource reference, cost estimate, test plan detail, report, slides with notes, demo script and viva questions. Most depend on the decisions above and on what actually gets built.
