#!/bin/bash
# Usage: eval-conditions.sh <src|copy-of-src> — synth probes-conditions.ts against that bridge and evaluate every
# deploy-time rendering for each input assignment in terraform and tofu console (one config per case).
set -u
. "$(dirname "$0")/providers.sh"
cd "$(dirname "$0")"
SRC=$1; O=$PWD/conditions/probes-$SRC; PLUG=${PLUGIN_DIR:-$PWD/../plugins}
mkdir -p "$PWD/conditions"  # gitignored: absent in a fresh checkout
export NODE_OPTIONS="--use-system-ca --max-old-space-size=8192 --preserve-symlinks"
mise x node@22 -- node_modules/.bin/tsx probes-conditions.ts "$SRC" "$O" > "$O.txt" 2>&1; grep -v "^provider::\|escape sequences" "$O.txt"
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
