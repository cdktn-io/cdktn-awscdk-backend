#!/bin/bash
# Conditions/Mappings rerun: same sweep as run-r1.sh into out-cond/, results-cond/, all-cond.json; compared with round 1.
set -eu
cd "$(dirname "$0")"
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
N="mise x node@22 -- node"
mkdir -p results-cond
$N harness.js --list lists/all.txt --out out-cond -j 8 --timeout 120 "$@" 2>&1 | tee results-cond/run.log
$N classify.js out-cond lists/all.txt --json all-cond.json
COV_RESULTS=results-cond $N summarize-all.js all-cond.json results-cond/missing-types.json > results-cond/tables.md
$N compare-runs.js all-r1.json all-cond.json > results-cond/compare.json
