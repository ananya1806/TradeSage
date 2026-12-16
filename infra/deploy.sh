#!/usr/bin/env bash
# Builds the app from this checkout and deploys the web stack, then uploads static files.
# Usage: AWS_PROFILE=<your own non-root profile> bash infra/deploy.sh [stage]   (default stage: dev)
set -euo pipefail
: "${AWS_PROFILE:=${AWS_ACCESS_KEY_ID:+ci}}"
: "${AWS_PROFILE:?Set AWS_PROFILE to your own non-root profile (or run with temporary credentials in the environment)}"
[ "$AWS_PROFILE" = ci ] && unset AWS_PROFILE
export AWS_REGION=us-east-1 SAM_CLI_TELEMETRY=0 NEXT_TELEMETRY_DISABLED=1
STAGE="${1:-dev}"
STACK="tradesage-${STAGE}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="${TMPDIR:-/tmp}/tradesage-${STAGE}-build"

who="$(aws sts get-caller-identity --query Arn --output text)"
case "$who" in *:root) echo "Refusing to deploy as the root user."; exit 1;; esac
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
ARTIFACTS="tradesage-artifacts-${ACCOUNT}"

cd "$ROOT"
npm ci --no-audit --no-fund
npm run lint
npm test
AUTH_SECRET=build-only-placeholder-build-only-placeholder npm run build

# Assemble the function folder outside the checkout.
rm -rf "$BUILD"; mkdir -p "$BUILD/fn"
FN="$BUILD/fn"
cp -R .next/standalone/. "$FN/"
mkdir -p "$FN/.next"; cp -R .next/static "$FN/.next/static"
[ -d public ] && cp -R public "$FN/public"
rm -rf "$FN"/node_modules/@img/sharp-darwin* "$FN"/node_modules/@img/sharp-libvips-darwin* "$FN/.data"
cp infra/run.sh "$FN/run.sh"; chmod +x "$FN/run.sh"

# The trade and jobs functions are single bundled files. Trade uses the AWS SDK from the Lambda runtime; jobs carries its own.
mkdir -p "$BUILD/jobs"
npx esbuild src/jobs/index.ts --bundle --platform=node --target=node22 --format=cjs --minify --sourcemap \
  --outfile="$BUILD/jobs/index.js"
mkdir -p "$BUILD/trade"
npx esbuild src/trade/index.ts --bundle --platform=node --target=node22 --format=cjs --minify --sourcemap \
  --external:'@aws-sdk/*' --outfile="$BUILD/trade/index.js"
cp infra/template.yaml "$BUILD/template.yaml"

aws s3api head-bucket --bucket "$ARTIFACTS" 2>/dev/null || aws s3api create-bucket --bucket "$ARTIFACTS" >/dev/null

# Keep the signing secret stable across deploys, in Parameter Store (works from CI too).
SECRET_NAME="/tradesage/${STAGE}/auth-secret"
AUTH_SECRET="$(aws ssm get-parameter --name "$SECRET_NAME" --with-decryption --query Parameter.Value --output text 2>/dev/null || true)"
if [ -z "$AUTH_SECRET" ]; then
  AUTH_SECRET="$(openssl rand -hex 32)"
  aws ssm put-parameter --name "$SECRET_NAME" --type SecureString --value "$AUTH_SECRET" >/dev/null
fi

# The Cognito user pool lives in its own stack (infra/auth.yaml), so it survives web-stack rebuilds.
AUTH_STACK="tradesage-auth-${STAGE}"
auth_out() { aws cloudformation describe-stacks --stack-name "$AUTH_STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
POOL_ID="$(auth_out UserPoolId)"; CLIENT_ID="$(auth_out AppClientId)"
[ -n "$POOL_ID" ] && [ "$POOL_ID" != "None" ] || { echo "Deploy $AUTH_STACK first (infra/auth.yaml)."; exit 1; }

cd "$BUILD"
sam deploy --region "$AWS_REGION" --template-file template.yaml --stack-name "$STACK" --s3-bucket "$ARTIFACTS" \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset \
  --tags project=tradesage stage="$STAGE" \
  --parameter-overrides "StageName=$STAGE" "AuthSecret=$AUTH_SECRET" "UserPoolId=$POOL_ID" "UserPoolClientId=$CLIENT_ID" ${ALERT_EMAIL:+"AlertEmail=$ALERT_EMAIL"} ${BEDROCK_MODEL_ID:+"BedrockModelId=$BEDROCK_MODEL_ID"} ${ALERT_FROM_EMAIL:+"AlertFromEmail=$ALERT_FROM_EMAIL"}

out() { aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
BUCKET="$(out StaticBucketName)"
aws s3 sync "$ROOT/.next/static" "s3://$BUCKET/_next/static" --delete \
  --cache-control "public,max-age=31536000,immutable"
echo "Site: $(out SiteUrl)"
