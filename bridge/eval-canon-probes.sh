#!/bin/bash
# Usage: eval-canon-probes.sh <src|copy-of-src> — synth probes-canon.ts against that bridge and evaluate every
# bridge-owned rendering in terraform and tofu console, one config per case.
set -u
. "$(dirname "$0")/providers.sh"
cd "$(dirname "$0")"
SRC=$1; O=$PWD/canon-diff/probes-$SRC; PLUG=${PLUGIN_DIR:-$PWD/../plugins}
export NODE_OPTIONS="--use-system-ca --max-old-space-size=8192 --preserve-symlinks"
mise x node@22 -- node_modules/.bin/tsx probes-canon.ts "$SRC" "$O/out" 2>&1 | grep -v "^provider::\|escape sequences" | tail -n 3
for spec in "terraform@1.17.0 terraform" "opentofu@1.13.2 tofu"; do
  set -- $spec
  E=$O/eval-$2; rm -rf "$E"; node eval-canon-probes.js build "$O/out/cases.json" "$E"
  ( cd "$E/base" && CHECKPOINT_DISABLE=1 provider_init "$2" "$1" -backend=false -input=false -no-color > init.log 2>&1 || echo "$2 init failed" )
  for c in "$E"/c*/; do
    n=$(basename "$c"); ln -s "$E/base/.terraform" "$c/.terraform"; cp "$E/base/.terraform.lock.hcl" "$c/"
    ( cd "$c" && echo 'jsonencode(local.v)' | CHECKPOINT_DISABLE=1 mise x "$1" -- "$2" console -no-color > "$E/$n.out" 2> "$E/$n.err" )
  done
  node eval-canon-probes.js check "$O/out/cases.json" "$E" > "$E/result.txt"; echo "== $2"; cat "$E/result.txt"
done
