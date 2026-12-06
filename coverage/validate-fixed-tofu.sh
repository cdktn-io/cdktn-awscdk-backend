#!/bin/bash
# Usage: validate-fixed-tofu.sh <compare.json> <out-dir> — offline `tofu validate` of every stack of every app that
# compare-runs.js lists as fixed (the harness itself validates with terraform only). One line per stack.
set -u
. "$(dirname "$0")/../bridge/providers.sh"
cd "$(dirname "$0")"
CMP=$1; OUT=$2
PLUG=${PLUGIN_DIR:-$(cd .. && pwd)/plugins-lift}
export CHECKPOINT_DISABLE=1 TF_CLI_CONFIG_FILE=/dev/null
W=$(mktemp -d)
for id in $(node -e 'for (const f of require(require("path").resolve(process.argv[1])).fixed) console.log(f.id)' "$CMP"); do
  for d in "$OUT/$id"/cdk.out/terraform/stacks/*/; do
    [ -f "$d/cdk.tf.json" ] || continue
    st=$(basename "$d"); D="$W/$id-$st"; mkdir -p "$D"; cp "$d/cdk.tf.json" "$D/"
    ( cd "$D" && provider_init tofu opentofu@1.13.2 -backend=false -input=false -no-color > init.log 2>&1; i=$?
      mise x opentofu@1.13.2 -- tofu validate -no-color > validate.log 2>&1; v=$?
      echo "$id/$st tofu init $i validate $v$( [ $v = 0 ] || echo " :: $(grep -m1 -E 'Error' validate.log)")" )
  done
done
rm -rf "$W"
