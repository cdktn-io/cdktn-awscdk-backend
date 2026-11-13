#!/bin/bash
# UpdatePolicy rerun (branch feat/update-policy): the cross-stack sweep (run-crossstack.sh, same awscc fork providers and
# bindings) into out-updatepolicy/, results-updatepolicy/, all-updatepolicy.json, compared with the cross-stack run
# (all-crossstack.json, 1,174 passes). `--drop` repeats it with context @cdktn/bridge:dropUnsupportedPolicies true
# (COV_CONTEXT) into out-updatepolicy-drop/ and all-updatepolicy-drop.json. Needs COV_FORK.
set -eu
cd "$(dirname "$0")"
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export PLUGIN_DIR=${PLUGIN_DIR:-$(cd .. && pwd)/plugins-lift}
export NODE_PATH=${NODE_PATH:-$COV_FORK/node_modules}
N="mise x node@22 -- node"
S=updatepolicy; R=results-updatepolicy
if [ "${1:-}" = --drop ]; then
  shift; S=updatepolicy-drop; R=results-updatepolicy/drop
  export COV_CONTEXT='{"@cdktn/bridge:dropUnsupportedPolicies":true}'
fi
mkdir -p $R
$N harness.js --list lists/all.txt --out out-$S -j 8 --timeout 120 "$@" 2>&1 | tee $R/run.log
$N classify.js out-$S lists/all.txt --json all-$S.json
COV_RESULTS=$R $N summarize-all.js all-$S.json $R/missing-types.json > $R/tables.md
$N compare-runs.js all-crossstack.json all-$S.json > $R/compare.json
