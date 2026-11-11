#!/bin/bash
# Synthesizes every app with the cdktn backend and the CloudFormation default, then validates offline.
# Usage: run-all.sh [plan]  (plan = also run the read-only terraform plan per app; needs AWS credentials in the environment)
set -u; MODE=${1:-}
cd "$(dirname "$0")"
export NODE_OPTIONS="--use-system-ca --max-old-space-size=8192 --preserve-symlinks"
TSX="mise x node@22 -- node_modules/.bin/tsx"
for spec in "a agnostic a-agnostic" "a concrete a-concrete" "b agnostic b" "c agnostic c"; do
  set -- $spec
  $TSX run.ts "$1" tf "out/$3" "$2" > "out/$3.log" 2>&1; echo "$3 tf synth exit $?"
  $TSX run.ts "$1" cfn "out/$3-cfn" "$2" > "out/$3-cfn.log" 2>&1; echo "$3 cfn synth exit $?"
  ./validate.sh "out/$3" "$3" | grep -E "exit|Error"
done
if [ "$MODE" = plan ]; then
  for n in a-agnostic a-concrete b c; do ./plan.sh "out/$n" "$n" terraform; done
fi
