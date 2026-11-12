#!/bin/bash
# Cross-stack rerun (branch feat/cross-stack): the lift sweep (run-lift.sh, same awscc fork providers and bindings) into
# out-crossstack/, results-crossstack/, all-crossstack.json, compared with the lift run (all-lift.json, 907 passes).
# Needs COV_FORK; NODE_PATH defaults to the fork's node_modules (README "Machine-specific").
set -eu
cd "$(dirname "$0")"
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export PLUGIN_DIR=${PLUGIN_DIR:-$(cd .. && pwd)/plugins-lift}
export NODE_PATH=${NODE_PATH:-$COV_FORK/node_modules}
N="mise x node@22 -- node"
mkdir -p results-crossstack
$N harness.js --list lists/all.txt --out out-crossstack -j 8 --timeout 120 "$@" 2>&1 | tee results-crossstack/run.log
$N classify.js out-crossstack lists/all.txt --json all-crossstack.json
COV_RESULTS=results-crossstack $N summarize-all.js all-crossstack.json results-crossstack/missing-types.json > results-crossstack/tables.md
$N compare-runs.js all-lift.json all-crossstack.json > results-crossstack/compare.json
# verifier round: against the implementer's run, kept as all-crossstack-impl.json (cp all-crossstack.json first)
if [ -f all-crossstack-impl.json ]; then $N compare-runs.js all-crossstack-impl.json all-crossstack.json > results-crossstack/compare-verifier.json; fi
$N analyze-crossstack.js out-crossstack all-crossstack.json all-lift.json > results-crossstack/crossstack-analysis.json
