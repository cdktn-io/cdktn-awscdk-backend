#!/bin/bash
# Usage: eval-canon.sh <evaldir> — runs <evaldir>/c.txt (from eval-canon.js build) in terraform and tofu console
# (cfncompat from ../plugins, so provider functions evaluate for real) and checks each pair.
set -u
. "$(dirname "$0")/providers.sh"
cd "$(dirname "$0")"
E=$1; PLUG=${PLUGIN_DIR:-$PWD/../plugins}
for spec in "terraform@1.17.0 terraform" "opentofu@1.13.2 tofu"; do
  set -- $spec
  D=$E-$2; rm -rf "$D"; mkdir -p "$D"; cp "$E/main.tf.json" "$D/"
  ( cd "$D" && CHECKPOINT_DISABLE=1 provider_init "$2" "$1" -backend=false -input=false -no-color > init.log 2>&1; echo "$2 init exit $?"
    CHECKPOINT_DISABLE=1 mise x "$1" -- "$2" console < "../$(basename "$E")/c.txt" > console.out 2> console.err; echo "$2 console exit $?"; head -c 600 console.err )
  node eval-canon.js check "$E" "$D/console.out" > "$D/result.txt"; echo "== $2"; cat "$D/result.txt"
done
