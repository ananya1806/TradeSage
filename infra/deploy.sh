#!/usr/bin/env bash
# Builds the app from this checkout and deploys the web stack, then uploads static files.
# Usage: AWS_PROFILE=<your own non-root profile> bash infra/deploy.sh [stage]   (default stage: dev)
set -euo pipefail
: "${AWS_PROFILE:?Set AWS_PROFILE to your own non-root profile}"
export AWS_PROFILE AWS_REGION=us-east-1 SAM_CLI_TELEMETRY=0 NEXT_TELEMETRY_DISABLED=1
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
DATABASE_URL=pglite://./.data/ci AUTH_SECRET=build-only-placeholder-build-only-placeholder npm run build

# Assemble the function folder outside the checkout.
rm -rf "$BUILD"; mkdir -p "$BUILD/fn"
FN="$BUILD/fn"
cp -R .next/standalone/. "$FN/"
mkdir -p "$FN/.next"; cp -R .next/static "$FN/.next/static"
[ -d public ] && cp -R public "$FN/public"
rm -rf "$FN"/node_modules/@img/sharp-darwin* "$FN"/node_modules/@img/sharp-libvips-darwin* "$FN/.data"
DATABASE_URL="pglite://$FN/seed-db" npm run db:migrate
cp infra/run.sh "$FN/run.sh"; chmod +x "$FN/run.sh"
cp infra/template.yaml "$BUILD/template.yaml"

aws s3api head-bucket --bucket "$ARTIFACTS" 2>/dev/null || aws s3api create-bucket --bucket "$ARTIFACTS" >/dev/null

# Keep the signing secret stable across deploys.
SECRET_FILE="${HOME}/.tradesage-${STAGE}-auth-secret"
[ -f "$SECRET_FILE" ] || { umask 077; openssl rand -hex 32 > "$SECRET_FILE"; }

cd "$BUILD"
sam deploy --template-file template.yaml --stack-name "$STACK" --s3-bucket "$ARTIFACTS" \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset \
  --tags project=tradesage stage="$STAGE" \
  --parameter-overrides "StageName=$STAGE" "AuthSecret=$(cat "$SECRET_FILE")"

out() { aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
BUCKET="$(out StaticBucketName)"
aws s3 sync "$ROOT/.next/static" "s3://$BUCKET/_next/static" --delete \
  --cache-control "public,max-age=31536000,immutable"
echo "Site: $(out SiteUrl)"
