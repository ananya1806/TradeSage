# TradeSage on AWS: handover

Read this first if you are picking up the project. Last updated 15 Dec 2026. Phase 1 (A1 to A6) and B1 (DynamoDB) are built; open items are listed below.

## Where things stand

| Area | State |
|---|---|
| Repository | `github.com/ananya1806/TradeSage` (private), branch `main` |
| Old repository | `noobacker/Virtual-Stock-Trading-Simulator`: **reference only, never commit to it** |
| Live reference | https://tradersage.vercel.app, still the working product |
| AWS | Region `us-east-1`. **Stack `tradesage-dev` is running** (Lambda, API Gateway, S3, CloudFront, WAF rate rule of 2000 requests per IP per 5 minutes; about $7/month while it exists; 14 DynamoDB tables, pay per request), plus artifacts bucket `tradesage-artifacts-<account>` |
| Dev URL | https://d1hvt0m8xjlhkr.cloudfront.net (changes if the stack is recreated) |
| Deployment target | AWS only. Vercel stays as the reference and fallback until parity is proven |
| Migration | Phase 1 and B1 built and deployed. Data lives in DynamoDB and persists. Login is still the app's own (Cognito pool exists but is not wired in). Bedrock, EventBridge, QuoteCache and idempotency are not built |

## Proven so far
- Yahoo data loads from Lambda: 354 of 354 requests succeeded in a short test.
- The app runs on Lambda behind API Gateway and CloudFront without a rewrite.
- On the dev URL: landing, login and sign-up pages, quotes, candles and search work; protected pages redirect; static files load from S3 and direct S3 access is denied.
- WAF blocks an IP after a 2600-request burst (403). API throttling returns 429 under bursts.
- A push to `main` runs CI and then deploys to `dev` from GitHub using OIDC; a real Cognito token was verified by `src/lib/cognito.ts`.
- Type check, 125 tests and build pass. The data tests run against DynamoDB Local, including 20 parallel buys and 10 parallel sells with no overspend or oversell.
- Against the real dev tables (15 Dec 2026): register, login, wrong-password refusal, a live BTC-USD buy, two parallel buys reconciling exactly, full sell, portfolio summary, account reset and user deletion all worked; the test user was deleted.
- `/api/health` reads DynamoDB through the Lambda role and returns ok.

**Not tested:** signed-in pages in a browser on the AWS URL (sign up there and click through the parity checklist); email sign-up with a real inbox; sustained load.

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

## Running AWS resources (us-east-1)
| Stack / item | What it holds | Delete with |
|---|---|---|
| `tradesage-dev` | Lambda, API Gateway, S3 static bucket, CloudFront, WAF rate rule (about $7/month), 14 DynamoDB tables `tradesage-dev-*`, log group, SNS topic, 4 alarms, dashboard `tradesage-dev` | `infra/teardown.sh dev` (deletes the data too) |
| `tradesage-ci` | GitHub OIDC provider and role `tradesage-github-deploy` (no stored keys) | `aws cloudformation delete-stack --stack-name tradesage-ci` |
| `tradesage-auth-dev` | Cognito user pool `tradesage-dev`, app client, `admin` group. Pool is retained if the stack is deleted | delete the stack, then the pool by hand |
| `tradesage-artifacts-<account>` | Deployment packages | empty and delete the bucket |
| SSM `/tradesage/dev/auth-secret` | Session-signing secret used by the deploy | `aws ssm delete-parameter` |

GitHub repository variable `AWS_DEPLOY_ROLE_ARN` points the deploy workflow at the role. Pushing to `main` runs CI, and when CI passes `.github/workflows/deploy.yml` deploys to `dev`.

## Open items before handover
- **Alarm email:** deploy once with `ALERT_EMAIL=you@example.com` (or set the repository variable `ALERT_EMAIL`), then click the confirmation link SNS sends. Until then alarms have no recipient. Test it with `aws cloudwatch set-alarm-state --alarm-name tradesage-dev-lambda-errors --state-value ALARM --state-reason test`.
- **SES:** verify a sender address in the SES console and submit the production-access request (needs a person, takes AWS about a day). Cognito uses its built-in sender, about 50 emails a day, until then.
- **Sign-up with a real inbox:** create an account in the Cognito pool (console or `aws cognito-idp sign-up`), confirm the emailed code, log in. A token for an admin-group test user was already verified by `src/lib/cognito.ts`; the test user was deleted.
- **Lambda concurrency:** this account allows 10 concurrent executions, so bursts return errors. An increase to 1000 was requested on 6 Dec 2026 (status CASE_OPENED, not yet approved). Check it with `aws service-quotas list-requested-service-quota-change-history-by-quota --service-code lambda --quota-code L-B99A9384`. If denied, ask for 100 to 200 in the support case.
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
Person A does phase 1, then hands over; person B does phase 2.
- **A1 Foundation:** done. **A2 web stack:** done and checked (public pages, quotes, candles, search, static files; direct S3 access denied).
- **A3** security edge: WAF rate rule deployed and proven (403 after a 2600-request burst); API throttle works; Lambda concurrency in this account is only 10, so ask AWS to raise it before load tests. **A4** deploy workflow, alarms and dashboard are built; **A5** Cognito pool, admin group and tested token check are built (not wired into the app); **A6** this handover.
- **B1** DynamoDB: built, deployed and checked (see Proven so far). **B2** Cognito in the app, **B3** trading, **B4** Bedrock, schedules and email, **B5** parity testing.

In the repository this file lives in `aws-migration/handover/`. Details: `../01-existing-system-audit.md`, `../02-target-architecture.md`, `../03-roadmap-two-person-plan.md`, `../04-feature-parity-checklist.md`.

## Open questions
- Deadline.
- Names of the two people and who is A (phase 1) and B (phase 2).
- Final approval of decisions D1 to D7 in the architecture document.

## Handing over (do this each time)
- [ ] Commit and push finished work; note any unfinished branch.
- [ ] Update "Where things stand" above.
- [ ] List every AWS resource still running, or delete it.
- [ ] Confirm the other person can run `check-setup.sh` successfully.
- [ ] Send no passwords or keys.
