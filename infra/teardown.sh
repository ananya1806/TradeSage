#!/usr/bin/env bash
# Deletes a web stack (and its static files) after you type "delete".
# Usage: AWS_PROFILE=<your own non-root profile> bash infra/teardown.sh [stage]
set -euo pipefail
: "${AWS_PROFILE:?Set AWS_PROFILE to your own non-root profile}"
export AWS_PROFILE AWS_REGION=us-east-1
STAGE="${1:-dev}"; STACK="tradesage-${STAGE}"

read -r -p "Delete stack $STACK and its static bucket? Type delete to continue: " answer
[ "$answer" = "delete" ] || { echo "Nothing deleted."; exit 0; }

BUCKET="$(aws cloudformation describe-stacks --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='StaticBucketName'].OutputValue" --output text 2>/dev/null || true)"
[ -n "$BUCKET" ] && [ "$BUCKET" != "None" ] && aws s3 rm "s3://$BUCKET" --recursive
aws cloudformation delete-stack --stack-name "$STACK"
echo "Waiting for deletion (CloudFront can take several minutes)..."
aws cloudformation wait stack-delete-complete --stack-name "$STACK"
echo "Remaining tradesage stacks:"
aws cloudformation list-stacks --stack-status-filter CREATE_COMPLETE UPDATE_COMPLETE DELETE_FAILED \
  --query "StackSummaries[?starts_with(StackName,'tradesage')].StackName" --output text
