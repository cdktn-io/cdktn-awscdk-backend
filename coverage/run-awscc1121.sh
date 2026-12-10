#!/bin/bash
# Full sweep after the cdktn-awscc bump to cdktn-io/awscc 1.112.1 (awscc_lambda_function un-frozen): same fork build,
# harness, cfncompat and aws-service-spec 0.1.234 as run-spec234.sh; @cdktn/awscc (bindings and bridge data) is packaged
# from the 1.112.1 schema (local-packages/), and both tools install awscc 1.112.1 from their registry.
#   bash run-awscc1121.sh integ|legacy [harness args]  -> out-awscc1121-<mode>/, all-awscc1121-<mode>.json,
#   results-awscc1121/<mode>/
# compare-spec234.json compares per app with all-spec234-<mode>.json (run-spec234.sh's output; not committed) when present.
set -eu
cd "$(dirname "$0")"
MODE=${1:?usage: run-awscc1121.sh integ|legacy [harness args]}; shift
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export PLUGIN_DIR=${PLUGIN_DIR:-$(cd .. && pwd)/plugins}
export NODE_PATH=${NODE_PATH:-$COV_FORK/node_modules}
N="mise x node@22 -- node"
S=awscc1121-$MODE; R=results-awscc1121/$MODE
mkdir -p $R
$N harness.js --list lists/all.txt --out out-$S -j "${COV_JOBS:-8}" --timeout 120 --context "$MODE" "$@" 2>&1 | tee $R/run.log
$N classify.js out-$S lists/all.txt --json all-$S.json
COV_RESULTS=$R $N summarize-all.js all-$S.json $R/missing-types.json > $R/tables.md
if [ -f all-spec234-$MODE.json ]; then $N compare-runs.js all-spec234-$MODE.json all-$S.json > $R/compare-spec234.json; fi
