#!/bin/bash
# Usage: run-probes.sh — runs every probe set against src/ and compares each outcome list with the recorded one in
# evidence/probes/. Synth only (no terraform/tofu, no AWS). Outputs go to out/probes/ and out/probe-* (probes.ts).
set -u
cd "$(dirname "$0")"
export NODE_OPTIONS="--use-system-ca --max-old-space-size=8192 --preserve-symlinks"
T="${TSX:-mise x node@22 -- node_modules/.bin/tsx}"
F='^provider::\|escape sequences'
O=out/probes; mkdir -p "$O"
$T probes.ts 2>&1 | grep -v "$F" > "$O/probes.txt"
$T probes3.ts "$O/p3" 2>&1 | grep -v "$F" > "$O/probes3.txt"
$T probes-defects.ts src "$O/defects" 2>&1 | grep -v "$F" > "$O/probes-defects.txt"
$T probes-fromcfn.ts src "$O/fromcfn" 2>&1 | grep -v "$F" > "$O/probes-fromcfn.txt"
$T probes-canon.ts src "$O/canon" 2>&1 | grep -v "$F" > "$O/probes-canon.txt"
$T probes-conditions.ts src "$O/conditions" 2>&1 | grep -v "$F" > "$O/probes-conditions.txt"
$T probes-nested.ts src "$O/nested" 2>&1 | grep -v "$F" > "$O/probes-nested.txt"
$T probes-crossstack.ts src "$O/crossstack" 2>&1 | grep -v "$F" > "$O/probes-crossstack.txt"
$T probes-updatepolicy.ts src "$O/updatepolicy" 2>&1 | grep -v "$F" > "$O/probes-updatepolicy.txt"
$T probes-signals.ts src "$O/signals" 2>&1 | grep -v "$F\|^\[WARNING\]\|addResourceDependency" > "$O/probes-signals.txt"
$T probes-dockerassets.ts src "$O/dockerassets" 2>&1 | grep -v "$F" > "$O/probes-dockerassets.txt"
$T probes-round2.ts src "$O/round2" 2>&1 | grep -v "$F" > "$O/probes-round2.txt"
$T probes-round3.ts src "$O/round3" 2>&1 | grep -v "$F" | grep -E "^[A-Za-z0-9-]+ (PASS|FAIL) " > "$O/probes-round3.txt"
rc=0
for n in probes probes3 probes-defects probes-fromcfn probes-canon probes-conditions probes-nested probes-crossstack probes-updatepolicy probes-signals probes-dockerassets probes-round2 probes-round3; do
  if diff -q "evidence/probes/$n.txt" "$O/$n.txt" > /dev/null; then echo "SAME $n ($(wc -l < "$O/$n.txt" | tr -d ' ') lines)"
  else echo "DIFF $n"; diff "evidence/probes/$n.txt" "$O/$n.txt"; rc=1; fi
done
exit $rc
