#!/bin/bash
# Round-3 sweeps (branch feat/verifier-round3): the full list once per context mode, same harness, fork build, awscc
# fork providers (PLUGIN_DIR, default ../plugins) and bindings as round 2.
#   bash run-round3.sh legacy   -> out-round3-legacy/, all-round3-legacy.json   (context as before: default flags)
#   bash run-round3.sh integ    -> out-round3-integ/,  all-round3-integ.json    (the integ runner's snapshot context)
# Summaries in results-round3/<mode>/ (tables.md, missing-types.json, compare.json against round 2's all-round2.json).
# Needs COV_FORK. Extra arguments go to harness.js.
set -eu
cd "$(dirname "$0")"
MODE=${1:?usage: run-round3.sh legacy|integ [harness args]}; shift
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export PLUGIN_DIR=${PLUGIN_DIR:-$(cd .. && pwd)/plugins}
export NODE_PATH=${NODE_PATH:-$COV_FORK/node_modules}
N="mise x node@22 -- node"
S=round3-$MODE; R=results-round3/$MODE
mkdir -p $R
$N harness.js --list lists/all.txt --out out-$S -j 8 --timeout 120 --context "$MODE" "$@" 2>&1 | tee $R/run.log
$N classify.js out-$S lists/all.txt --json all-$S.json
COV_RESULTS=$R $N summarize-all.js all-$S.json $R/missing-types.json > $R/tables.md
if [ -f all-round2.json ]; then $N compare-runs.js all-round2.json all-$S.json > $R/compare-round2.json; fi
