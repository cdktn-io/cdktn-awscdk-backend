#!/bin/bash
# Usage: run-probes.sh — runs every probe set against src/ and compares each outcome list with the recorded one in
# evidence/probes/. Synth only (no terraform/tofu, no AWS). Outputs go to out/probes/ and out/probe-* (probes.ts).
set -u
cd "$(dirname "$0")"
export NODE_OPTIONS="--use-system-ca --max-old-space-size=8192"
T="${TSX:-mise x node@22 -- node_modules/.bin/tsx}"
F='^provider::\|escape sequences'
O=out/probes; mkdir -p "$O"
$T probes-updatepolicy.ts lib "$O/updatepolicy" 2>&1 | grep -v "$F" > "$O/probes-updatepolicy.txt"
$T probes-signals.ts lib "$O/signals" 2>&1 | grep -v "$F\|^\[WARNING\]\|addResourceDependency" > "$O/probes-signals.txt"
$T probes-round2.ts lib "$O/round2" 2>&1 | grep -v "$F" > "$O/probes-round2.txt"
$T probes-pipelines.ts lib "$O/pipelines" 2>&1 | grep -v "$F" > "$O/probes-pipelines.txt"
$T probes-retain.ts lib "$O/retain" 2>&1 | grep -v "$F" > "$O/probes-retain.txt"
$T probes-round3.ts lib "$O/round3" 2>&1 | grep -v "$F" | grep -E "^[A-Za-z0-9-]+ (PASS|FAIL) " > "$O/probes-round3.txt"
rc=0
for n in probes-updatepolicy probes-signals probes-round2 probes-pipelines probes-retain probes-round3; do
  if diff -q "evidence/probes/$n.txt" "$O/$n.txt" > /dev/null; then echo "SAME $n ($(wc -l < "$O/$n.txt" | tr -d ' ') lines)"
  else echo "DIFF $n"; diff "evidence/probes/$n.txt" "$O/$n.txt"; rc=1; fi
done
exit $rc
