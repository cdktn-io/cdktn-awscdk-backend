#!/bin/bash
# Lifted-awscc rerun: same sweep as run-cond.sh into out-lift/, results-lift/, all-lift.json, against the awscc fork
# with four suppressed types lifted (PLUGIN_DIR, default ../plugins-lift) and bindings/bridge data generated from it.
# Compared with the nested-flatten verifier round (all-verifyround.json, 775 passes).
set -eu
cd "$(dirname "$0")"
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export PLUGIN_DIR=${PLUGIN_DIR:-$(cd .. && pwd)/plugins-lift}
N="mise x node@22 -- node"
mkdir -p results-lift
$N harness.js --list lists/all.txt --out out-lift -j 8 --timeout 120 "$@" 2>&1 | tee results-lift/run.log
$N classify.js out-lift lists/all.txt --json all-lift.json
COV_RESULTS=results-lift $N summarize-all.js all-lift.json results-lift/missing-types.json > results-lift/tables.md
$N compare-runs.js all-verifyround.json all-lift.json > results-lift/compare.json
