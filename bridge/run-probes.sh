#!/bin/bash
# Usage: run-probes.sh — runs every probe set against src/ and compares each outcome list with the recorded one in
# evidence/probes/. Synth only (no terraform/tofu, no AWS). Outputs go to out/probes/ and out/probe-* (probes.ts).
set -u
cd "$(dirname "$0")"
export NODE_OPTIONS="--use-system-ca --max-old-space-size=8192"
T="${TSX:-mise x node@22 -- node_modules/.bin/tsx}"
F='^provider::\|escape sequences'
O=out/probes; mkdir -p "$O"
rc=0
for n in; do
  if diff -q "evidence/probes/$n.txt" "$O/$n.txt" > /dev/null; then echo "SAME $n ($(wc -l < "$O/$n.txt" | tr -d ' ') lines)"
  else echo "DIFF $n"; diff "evidence/probes/$n.txt" "$O/$n.txt"; rc=1; fi
done
exit $rc
