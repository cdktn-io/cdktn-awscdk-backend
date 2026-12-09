#!/bin/bash
# Full sweep after cdktn-awscc PR #14 (@aws-cdk/aws-service-spec 0.1.234, the aws-cdk-lib v2.278.0 pin): same fork
# build, harness, providers and awscc 1.112.0 schema as run-aws278.sh; only the bindings and bridge data are regenerated.
#   bash run-spec234.sh integ|legacy [harness args]  -> out-spec234-<mode>/, all-spec234-<mode>.json, results-spec234/<mode>/
# compare-aws278.json compares per app with all-aws278-<mode>.json (run-aws278.sh's output; not committed) when present.
set -eu
cd "$(dirname "$0")"
MODE=${1:?usage: run-spec234.sh integ|legacy [harness args]}; shift
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export PLUGIN_DIR=${PLUGIN_DIR:-$(cd .. && pwd)/plugins}
export NODE_PATH=${NODE_PATH:-$COV_FORK/node_modules}
N="mise x node@22 -- node"
S=spec234-$MODE; R=results-spec234/$MODE
mkdir -p $R
$N harness.js --list lists/all.txt --out out-$S -j "${COV_JOBS:-8}" --timeout 120 --context "$MODE" "$@" 2>&1 | tee $R/run.log
$N classify.js out-$S lists/all.txt --json all-$S.json
COV_RESULTS=$R $N summarize-all.js all-$S.json $R/missing-types.json > $R/tables.md
if [ -f all-aws278-$MODE.json ]; then $N compare-runs.js all-aws278-$MODE.json all-$S.json > $R/compare-aws278.json; fi
