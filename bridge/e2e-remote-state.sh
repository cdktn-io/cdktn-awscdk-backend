#!/bin/bash
# Usage: e2e-remote-state.sh [probe case dir] [workdir] — local end-to-end proof of the cross-stack wiring, no AWS:
# the bridge's output/remote-state JSON on terraform_data stand-ins (e2e-remote-state.js), applied with the local backend
# by terraform and by tofu: producer v1, consumer reads v1; producer v2, consumer plan shows the change, apply reads v2.
set -u
cd "$(dirname "$0")"
C=${1:-out/probes/crossstack/strong-reference}; W=${2:-out/e2e-remote-state}
export CHECKPOINT_DISABLE=1 TF_CLI_CONFIG_FILE=/dev/null TF_IN_AUTOMATION=1
for TOOL in terraform tofu; do
  if [ $TOOL = terraform ]; then V="terraform@1.17.0"; else V="opentofu@1.13.2"; fi
  T="mise x $V -- $TOOL"; D=$W/$TOOL; rm -rf "$D"
  echo "==== $TOOL"
  VALUE=bucket-v1 mise x node@22 -- node e2e-remote-state.js "$C" "$D"
  echo "-- Consumer data source (verbatim from the bridge):"; mise x node@22 -- node -e 'console.log(JSON.stringify(require(process.argv[1]).data))' "$PWD/$D/stacks/Consumer/main.tf.json"
  echo "-- Consumer plan before the producer was applied:"
  ( cd "$D/stacks/Consumer" && $T init -input=false -no-color > /dev/null && $T plan -no-color 2>&1 | grep -E "Error|No stored state|Unable to find remote state" | head -3 )
  ( cd "$D/stacks/Producer" && $T init -input=false -no-color > /dev/null && $T apply -auto-approve -no-color > /dev/null && echo "-- Producer applied, outputs:" && $T output -no-color )
  ( cd "$D/stacks/Consumer" && $T apply -auto-approve -no-color > /dev/null && echo "-- Consumer applied, outputs:" && $T output -no-color )
  VALUE=bucket-v2 mise x node@22 -- node e2e-remote-state.js "$C" "$D"
  ( cd "$D/stacks/Producer" && $T apply -auto-approve -no-color > /dev/null && echo "-- Producer re-applied with bucket-v2" )
  ( cd "$D/stacks/Consumer" && echo "-- Consumer plan after the producer changed:" && $T plan -no-color 2>&1 | grep -E '^\s+[~+-] |Plan:|No changes' | head -12 \
    && $T apply -auto-approve -no-color > /dev/null && echo "-- Consumer applied, outputs:" && $T output -no-color )
  echo "-- state files:"; ( cd "$D/stacks" && ls Producer/terraform.tfstate Consumer/terraform.tfstate )
done
