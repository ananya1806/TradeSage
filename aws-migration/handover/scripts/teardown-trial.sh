#!/usr/bin/env bash
# Deletes the trial stack and its artifact bucket, then shows that both are gone.
# Usage: AWS_PROFILE=<your profile> bash teardown-trial.sh
set -euo pipefail
: "${AWS_PROFILE:?Set AWS_PROFILE to your own non-root profile}"
export AWS_PROFILE AWS_REGION=us-east-1
STACK=tradesage-trial
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
BUCKET="tradesage-trial-artifacts-${ACCOUNT}"

read -r -p "Delete stack $STACK and bucket $BUCKET? Type delete to continue: " answer
[ "$answer" = "delete" ] || { echo "Nothing deleted."; exit 0; }

aws cloudformation delete-stack --stack-name "$STACK"
echo "Waiting for the stack to be deleted (CloudFront can take several minutes)..."
aws cloudformation wait stack-delete-complete --stack-name "$STACK"
if aws s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1; then
  aws s3 rm "s3://$BUCKET" --recursive
  aws s3api delete-bucket --bucket "$BUCKET"
fi
echo "Remaining tradesage stacks:"
aws cloudformation list-stacks --stack-status-filter CREATE_COMPLETE UPDATE_COMPLETE DELETE_FAILED \
  --query "StackSummaries[?starts_with(StackName,'tradesage')].StackName" --output text
