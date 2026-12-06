#!/bin/bash
# Usage: plan3.sh <outdir> <name> [terraform|tofu] — read-only plan (local backend, no apply). Uses the AWS credentials in the environment; AWS_REGION defaults to us-east-1
# Like plan.sh, but copies the whole stack dir (see validate3.sh).
set -u
. "$(dirname "$0")/providers.sh"
OUT=$1; NAME=$2; TOOL=${3:-terraform}; HERE=$(cd "$(dirname "$0")" && pwd); PLUG=${PLUGIN_DIR:-$HERE/../plugins}
if [ $TOOL = terraform ]; then V="terraform@1.17.0"; else V="opentofu@1.13.2"; fi
D=$HERE/plan3/$NAME-$TOOL; rm -rf "$D"; mkdir -p "$D"; cp -R "$OUT"/terraform/stacks/*/. "$D/"
cd "$D"
CHECKPOINT_DISABLE=1 provider_init $TOOL $V -input=false -no-color > init.log 2>&1; echo "init exit $?"
T0=$(date +%s)
CHECKPOINT_DISABLE=1 AWS_REGION=${AWS_REGION:-us-east-1} mise x $V -- $TOOL plan -input=false -no-color -lock=false -out=plan.bin > plan.log 2>&1; echo "$TOOL plan exit $? ($(( $(date +%s) - T0 ))s)"
grep -E "^Plan:|Error|No changes" plan.log | head -20
CHECKPOINT_DISABLE=1 mise x $V -- $TOOL show -json plan.bin > plan.json 2>/dev/null
