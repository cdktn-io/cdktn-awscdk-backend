#!/bin/bash
# Full sweep after stack tags moved to aws-cdk's tag managers (2026-12-10): same inputs as run-awscc1121.sh.
#   bash run-tagmanager.sh integ|legacy [harness args]  -> out-tagmanager-<mode>/, all-tagmanager-<mode>.json,
#   results-tagmanager/<mode>/
# compare-awscc1121.json compares per app with all-awscc1121-<mode>.json (run-awscc1121.sh's output; not committed) when present.
set -eu
cd "$(dirname "$0")"
MODE=${1:?usage: run-tagmanager.sh integ|legacy [harness args]}; shift
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export PLUGIN_DIR=${PLUGIN_DIR:-$(cd .. && pwd)/plugins}
export NODE_PATH=${NODE_PATH:-$COV_FORK/node_modules}
N="mise x node@22 -- node"
S=tagmanager-$MODE; R=results-tagmanager/$MODE
mkdir -p $R
$N harness.js --list lists/all.txt --out out-$S -j "${COV_JOBS:-8}" --timeout 120 --context "$MODE" "$@" 2>&1 | tee $R/run.log
$N classify.js out-$S lists/all.txt --json all-$S.json
COV_RESULTS=$R $N summarize-all.js all-$S.json $R/missing-types.json > $R/tables.md
if [ -f all-awscc1121-$MODE.json ]; then $N compare-runs.js all-awscc1121-$MODE.json all-$S.json > $R/compare-awscc1121.json; fi
