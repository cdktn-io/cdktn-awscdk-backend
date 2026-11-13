#!/bin/bash
# Docker image asset rerun (branch feat/docker-assets): the UpdatePolicy sweep (run-updatepolicy.sh, same awscc fork
# providers and bindings) into out-dockerassets/, results-dockerassets/, all-dockerassets.json, compared with the
# UpdatePolicy run (all-updatepolicy.json, 1,236 passes). Needs COV_FORK.
set -eu
cd "$(dirname "$0")"
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export PLUGIN_DIR=${PLUGIN_DIR:-$(cd .. && pwd)/plugins-lift}
export NODE_PATH=${NODE_PATH:-$COV_FORK/node_modules}
N="mise x node@22 -- node"
S=dockerassets; R=results-dockerassets
mkdir -p $R
$N harness.js --list lists/all.txt --out out-$S -j 8 --timeout 120 "$@" 2>&1 | tee $R/run.log
$N classify.js out-$S lists/all.txt --json all-$S.json
COV_RESULTS=$R $N summarize-all.js all-$S.json $R/missing-types.json > $R/tables.md
$N compare-runs.js all-updatepolicy.json all-$S.json > $R/compare.json
