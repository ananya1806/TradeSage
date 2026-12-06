#!/usr/bin/env bash
# Read-only check that a new machine is ready. Usage: AWS_PROFILE=<your profile> bash check-setup.sh
for c in git node npm aws sam python3; do
  command -v "$c" >/dev/null && echo "ok       $c" || echo "MISSING  $c"
done
who="$(aws sts get-caller-identity --query Arn --output text 2>/dev/null)"
case "$who" in
  "")      echo "MISSING  AWS sign-in (run: aws login --profile <your profile>)";;
  *:root)  echo "WRONG    signed in as root; use your own IAM user";;
  *)       echo "ok       AWS user ${who##*/}";;
esac
git ls-remote https://github.com/ananya1806/TradeSage >/dev/null 2>&1 && echo "ok       repo access" || echo "MISSING  access to ananya1806/TradeSage"
