#!/bin/bash
# Usage: eval-nested.sh — synth app G (variant ifs-only: the nested-parameter conditions A, D and F stay deploy-time)
# and evaluate those renderings for DeploymentStage=prod/dev in terraform and tofu console, against the value
# CloudFormation would deliver. Reuses eval-conditions.js (one config per case, references swapped for variables).
set -u
. "$(dirname "$0")/providers.sh"
cd "$(dirname "$0")"
O=$PWD/conditions/nested; PLUG=${PLUGIN_DIR:-$PWD/../plugins}; mkdir -p "$O"
export NODE_OPTIONS="--use-system-ca --max-old-space-size=8192 --preserve-symlinks"
mise x node@22 -- node_modules/.bin/tsx run.ts g tf "$O/g" ifs-only > "$O/g.log" 2>&1 || { echo "synth failed"; exit 1; }
mise x node@22 -- node -e '
const fs = require("fs");
const tf = JSON.parse(fs.readFileSync(process.argv[1] + "/g/terraform/stacks/SegmentedApp/cdk.tf.json", "utf8"));
const one = (t, suffix) => Object.entries(tf.resource[t]).find(([k]) => k.endsWith(suffix))[1];
const P = { DeploymentStage: "prod" }, D = { DeploymentStage: "dev" };
const cases = [
  { name: "A-ssm-value", expr: one("awscc_ssm_parameter", "_Endpoint").value, assigns: [{ vars: P, expect: "https://api.example.com" }, { vars: D, expect: "dev" }] },
  { name: "D-lambda-memory", expr: one("awscc_lambda_function", "_Worker").memory_size, assigns: [{ vars: P, expect: 1024 }, { vars: D, expect: 128 }] },
  { name: "F-custom-resource-items", expr: one("cfncompat_custom_resource", "_Seed").resource_properties.Items, assigns: [
    { vars: P, expect: [{ name: "x", size: "10" }, { name: "y", size: "20" }] }, { vars: D, expect: [{ name: "a", size: "1" }, { name: "b", size: "2" }] }] },
].map(c => ({ ...c, tf }));
fs.writeFileSync(process.argv[1] + "/cases.json", JSON.stringify(cases, null, 1));
' "$O"
for spec in "terraform@1.17.0 terraform" "opentofu@1.13.2 tofu"; do
  set -- $spec
  E=$O/eval-$2; rm -rf "$E"; mise x node@22 -- node eval-conditions.js build "$O/cases.json" "$E"
  ( cd "$E/base" && CHECKPOINT_DISABLE=1 provider_init "$2" "$1" -backend=false -input=false -no-color > init.log 2>&1 || echo "$2 init failed" )
  for c in "$E"/c*/; do
    n=$(basename "$c"); ln -s "$E/base/.terraform" "$c/.terraform"; cp "$E/base/.terraform.lock.hcl" "$c/"
    for a in "$c"args*; do
      j=${a##*args}
      ( cd "$c" && echo 'jsonencode(local.v)' | CHECKPOINT_DISABLE=1 mise x "$1" -- "$2" console -no-color $(cat "$a") > "$E/${n}_$j.out" 2> "$E/${n}_$j.err" )
    done
  done
  mise x node@22 -- node eval-conditions.js check "$O/cases.json" "$E" > "$E/result.txt"; echo "== $2"; cat "$E/result.txt"
done
