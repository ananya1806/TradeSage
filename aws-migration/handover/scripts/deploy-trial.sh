#!/usr/bin/env bash
# Builds the app and deploys the temporary trial stack (throwaway database, public URL).
# Usage: AWS_PROFILE=<your profile> bash deploy-trial.sh
set -euo pipefail
: "${AWS_PROFILE:?Set AWS_PROFILE to your own non-root profile}"
export AWS_PROFILE AWS_REGION=us-east-1 SAM_CLI_TELEMETRY=0 NEXT_TELEMETRY_DISABLED=1

HERE="$(cd "$(dirname "$0")/.." && pwd)"
# Build outside any checkout, so Next.js does not pick up a parent package-lock.json.
BUILD="${TMPDIR:-/tmp}/tradesage-trial-build"
REPO="${REPO_URL:-https://github.com/ananya1806/TradeSage}"
STACK=tradesage-trial

who="$(aws sts get-caller-identity --query Arn --output text)"
case "$who" in *:root) echo "Refusing to deploy as the root user."; exit 1;; esac

rm -rf "$BUILD"; mkdir -p "$BUILD/fn"
git clone -q "$REPO" "$BUILD/src"
cd "$BUILD/src"
npm ci --no-audit --no-fund
npm install next@16.4.6 --save-exact --no-audit --no-fund
python3 -I - <<'PY'
s = open('next.config.ts').read()
if 'output: "standalone"' not in s:
    a = "  reactStrictMode: true,\n"
    assert a in s, "next.config.ts changed; add the two settings by hand"
    s = s.replace(a, a + '  output: "standalone",\n  experimental: { serverActions: { allowedOrigins: ["*.cloudfront.net"] } },\n')
    open('next.config.ts', 'w').write(s)
PY
npm run lint
npm test
DATABASE_URL=pglite://./.data/ci AUTH_SECRET=build-only-placeholder-build-only-placeholder npm run build

FN="$BUILD/fn"
cp -R .next/standalone/. "$FN/"
mkdir -p "$FN/.next"; cp -R .next/static "$FN/.next/static"
[ -d public ] && cp -R public "$FN/public"
rm -rf "$FN"/node_modules/@img/sharp-darwin* "$FN"/node_modules/@img/sharp-libvips-darwin* "$FN/.data"
DATABASE_URL="pglite://$FN/seed-db" npm run db:migrate
cp "$HERE/trial/run.sh" "$FN/run.sh"; chmod +x "$FN/run.sh"

ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
BUCKET="tradesage-trial-artifacts-${ACCOUNT}"
aws s3api head-bucket --bucket "$BUCKET" 2>/dev/null || aws s3api create-bucket --bucket "$BUCKET" >/dev/null

cp "$HERE/trial/template.yaml" "$BUILD/template.yaml"
cd "$BUILD"
sam deploy --template-file template.yaml --stack-name "$STACK" --s3-bucket "$BUCKET" \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --tags project=tradesage \
  --parameter-overrides "AuthSecret=$(openssl rand -hex 32)"
