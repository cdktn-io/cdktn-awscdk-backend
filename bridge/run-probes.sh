#!/bin/bash
# Usage: run-probes.sh — runs every probe set against src/ and compares each outcome list with the recorded one in
# evidence/probes/. Synth only (no terraform/tofu, no AWS). Outputs go to out/probes/ and out/probe-* (probes.ts).
set -u
cd "$(dirname "$0")"
export NODE_OPTIONS="--use-system-ca --max-old-space-size=8192"
T="${TSX:-mise x node@22 -- node_modules/.bin/tsx}"
F='^provider::\|escape sequences'
O=out/probes; mkdir -p "$O"
$T probes.ts 2>&1 | grep -v "$F" > "$O/probes.txt"
$T probes3.ts "$O/p3" 2>&1 | grep -v "$F" > "$O/probes3.txt"
$T probes-defects.ts lib "$O/defects" 2>&1 | grep -v "$F" > "$O/probes-defects.txt"
$T probes-fromcfn.ts lib "$O/fromcfn" 2>&1 | grep -v "$F" > "$O/probes-fromcfn.txt"
$T probes-canon.ts lib "$O/canon" 2>&1 | grep -v "$F" > "$O/probes-canon.txt"
$T probes-conditions.ts lib "$O/conditions" 2>&1 | grep -v "$F" > "$O/probes-conditions.txt"
$T probes-nested.ts lib "$O/nested" 2>&1 | grep -v "$F" > "$O/probes-nested.txt"
$T probes-crossstack.ts lib "$O/crossstack" 2>&1 | grep -v "$F" > "$O/probes-crossstack.txt"
$T probes-updatepolicy.ts lib "$O/updatepolicy" 2>&1 | grep -v "$F" > "$O/probes-updatepolicy.txt"
$T probes-signals.ts lib "$O/signals" 2>&1 | grep -v "$F\|^\[WARNING\]\|addResourceDependency" > "$O/probes-signals.txt"
$T probes-dockerassets.ts lib "$O/dockerassets" 2>&1 | grep -v "$F" > "$O/probes-dockerassets.txt"
$T probes-dsql.ts lib "$O/dsql" 2>&1 | grep -v "$F" > "$O/probes-dsql.txt"
$T probes-synthesizer.ts lib "$O/synthesizer" 2>&1 | grep -v "$F" > "$O/probes-synthesizer.txt"
$T probes-round2.ts lib "$O/round2" 2>&1 | grep -v "$F" > "$O/probes-round2.txt"
$T probes-pipelines.ts lib "$O/pipelines" 2>&1 | grep -v "$F" > "$O/probes-pipelines.txt"
$T probes-retain.ts lib "$O/retain" 2>&1 | grep -v "$F" > "$O/probes-retain.txt"
$T probes-round3.ts lib "$O/round3" 2>&1 | grep -v "$F" | grep -E "^[A-Za-z0-9-]+ (PASS|FAIL) " > "$O/probes-round3.txt"
$T probes-ssm-lists.ts lib "$O/ssm-lists" 2>&1 | grep -v "$F" > "$O/probes-ssm-lists.txt"
$T probes-iam.ts lib "$O/iam" 2>&1 | grep -v "$F" > "$O/probes-iam.txt"
rc=0
for n in probes probes3 probes-defects probes-fromcfn probes-canon probes-conditions probes-nested probes-crossstack probes-updatepolicy probes-signals probes-dockerassets probes-dsql probes-synthesizer probes-round2 probes-pipelines probes-retain probes-round3 probes-ssm-lists probes-iam; do
  if diff -q "evidence/probes/$n.txt" "$O/$n.txt" > /dev/null; then echo "SAME $n ($(wc -l < "$O/$n.txt" | tr -d ' ') lines)"
  else echo "DIFF $n"; diff "evidence/probes/$n.txt" "$O/$n.txt"; rc=1; fi
done
exit $rc
