#!/bin/bash
# Round-1 rerun after the bridge-defect fixes: same sweep as run-all.sh, into out-r1/ and results-r1/, so the first
# full run (out-all/, all.json, results/) stays as the baseline. Resumable like run-all.sh.
set -eu
cd "$(dirname "$0")"
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
N="mise x node@22 -- node"
mkdir -p results-r1
$N harness.js --list lists/all.txt --out out-r1 -j 8 --timeout 120 "$@" 2>&1 | tee results-r1/run.log
$N classify.js out-r1 lists/all.txt --json all-r1.json
COV_RESULTS=results-r1 $N summarize-all.js all-r1.json results-r1/missing-types.json > results-r1/tables.md
$N compare-runs.js all.json all-r1.json > results-r1/compare.json
