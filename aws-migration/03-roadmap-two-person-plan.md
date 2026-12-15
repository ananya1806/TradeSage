# TradeSage: migration roadmap for two people

**Goal: full replication.** Every feature on Vercel today must work on AWS, tracked in `04-feature-parity-checklist.md`. Work happens in a new repository.

**Person A: phase 1.** Foundation, permanent web stack, security edge, auto-deploy and monitoring, Cognito set up on its own, then hands the repository over.
**Person B: phase 2.** DynamoDB, Cognito in the app, trading, AI and jobs, final testing.

Put names against A and B. B does the heavier, code-level work, so give B to the person who knows the codebase better.

## 1. Week-one checks (before any rewrite)

| Check | Owner | Pass when |
|---|---|---|
| Next.js 16 runs in Lambda behind API Gateway and CloudFront | A | Landing page loads and one server action succeeds (public pages passed; sign-up untested) |
| Yahoo reachable from Lambda in us-east-1 | A | 100 mixed-market requests succeed at the app's normal rate, including fundamentals |
| Bedrock model access | B | One JSON response from the chosen model |
| SES identity and production-access request | A | Request submitted, demo addresses verified |
| Baseline | both | `npm ci`, `npm run lint`, `npm test`, `npm run build` pass; screenshots of each feature on Vercel |

If the Yahoo check fails, stop and rethink market data before going further.

**Yahoo check result (5 Dec 2026): passed.** A temporary Lambda in us-east-1 ran 118 requests three times (100 quotes plus candles, history, search, statements, fundamentals, news and SEC); all 354 succeeded. The function, role and logs were then deleted. This was a short test, not a sustained load test.

## 2. Two phases, one handover

**Phase 1 is person A.** Everything here can be built and tested without the new database, so A can finish it alone and then hand over the repository.
**Phase 2 is person B.** B takes the repository exactly as A leaves it and carries on.

| # | Step | Phase | Owner | What gets built | Done when |
|---|---|---|---|---|---|
| A1 | Foundation | 1 | A | Next.js 16.4.6 and AWS settings (**done**) | Pushed, CI passes |
| A2 | Permanent web stack (**done**) | 1 | A | SAM template: Lambda, API Gateway, S3 static files, CloudFront. Deployed as a `dev` stack with a throwaway database | Site loads on the AWS address; public pages and data endpoints work |
| A3 | Security edge (**done**) | 1 | A | WAF rate rule, API throttling, security headers check, certificate and domain only if you have one | Direct S3 access denied; throttling proven |
| A4 | Auto-deploy and monitoring (**built; alarm email needs an address**) | 1 | A | GitHub Actions deploys to `dev` with OIDC (no stored keys); CloudWatch dashboard, alarms, SNS email | A push to main deploys; test alarm email arrives |
| A5 | Cognito, standalone (**built; SES request needs a person**) | 1 | A | User pool, `admin` group, SES production request submitted, sign-up, email verification and login tested; token-check code written with unit tests. **Not yet wired into the app** | A test user can sign up, verify and obtain a valid token |
| A6 | Handover (**written; B's own IAM user and first deploy still to do**) | 1 | A | Update `HANDOVER.md`, list every running resource, B runs the setup check | B can deploy and delete the stack |
| B1 | DynamoDB (**built**) | 2 | B | Tables and data layer; port wallet, portfolio, watchlist, alerts, orders, history, leaderboard, predictions | Existing tests pass against DynamoDB |
| B2 | Cognito in the app (**built**) | 2 | B | Replace the custom login with Cognito; create the account and $100,000 balance on first sign-in; migrate or reset existing users | New user verifies email, logs in, sees balance |
| B3 | Trading | 2 | B | Trade Executor Lambda with conditional transactions, idempotency, API Gateway route and authorizer | Concurrency test shows zero overspend or oversell |
| B4 | AI and jobs | 2 | B | Bedrock replaces Groq; EventBridge schedules; QuoteCache; email alerts | All AI features work with fallback; a scheduled order fills |
| B5 | Final testing | 2 | B | Walk the parity checklist, security and load tests, fix audit defects as announced changes, comparison with Vercel, rollback rehearsal | Targets met; Vercel kept as fallback |

```mermaid
flowchart LR
  A1[A1 Foundation] --> A2[A2 Web stack] --> A3[A3 Security edge] --> A4[A4 Deploy + monitoring] --> A5[A5 Cognito standalone] --> A6[A6 Handover]
  A6 --> B1[B1 DynamoDB] --> B2[B2 Cognito in app] --> B3[B3 Trading] --> B4[B4 AI + jobs] --> B5[B5 Testing]
```

**While A works,** B can prepare without touching A's files: request Bedrock model access, draft the DynamoDB table design for review, and read the audit and parity checklist. B should not edit the data layer until A has handed over, to avoid conflicts.

**Open before B5 load tests:** the Lambda concurrency limit is 10; an increase to 1000 was requested on 6 Dec 2026 and is pending.

**Cost to confirm first:** WAF and a custom domain bill monthly even with no traffic. A confirms with you before enabling either.

## 3. Rough timing (estimates, not measurements)

| Phase | Steps | Effort |
|---|---|---|
| 1 (A) | A1-A6 | About 4-6 days |
| 2 (B) | B1-B5 | About 9-12 days, plus the report and demo |

## 4. Working together
- One shared AWS account with a separate IAM identity each; no shared root login.
- One `dev` stack while A builds. B may add a second stack for experiments. Delete idle stacks.
- Short branches off `main`; the other person reviews every pull request.
- A and B do not edit the same files at the same time: A works first, B starts after the A6 handover.
- After each step, the builder explains it to the other. Both of you will be asked about everything.
- Keep a one-line-per-decision log in the repo.

## 5. How the three targets get measured

| Target | Measurement |
|---|---|
| Trade under 1 s at p95 | Load test `POST /trade` with at least 500 trades; CloudWatch p95 latency, with cold starts reported |
| 90%+ fewer market API calls | `cacheHit / (cacheHit + upstreamCall)` custom metrics during the load test |
| Zero overspend or oversell | 100 parallel orders against one account that can afford only some; then reconcile cash, holdings and ledger |

## 6. Questions for you

1. When are the final submission and presentation?
2. Who are the two people, given the diagram lists four members? Does the course need to be told?
3. Do you approve D1 to D7 in `02-target-architecture.md`, especially Next.js on Lambda and DynamoDB?
4. Is the instructor expecting the submitted diagram exactly, or are justified changes allowed?
5. Who owns the Vercel project and GitHub repo, and is any production user data worth keeping?
6. Which AWS account will you use, how old is it, and does it have course credits? What is your spending limit?
7. Do you have or want a domain? Without one, skip Route 53 and use the CloudFront URL.

## 7. Not yet produced
Authentication, market-data, AI and CI/CD diagrams, the AWS resource reference, cost estimate, test plan detail, report, demo script and viva questions. The presentation is deferred for now. Most depend on the decisions above and on what actually gets built.
