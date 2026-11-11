#!/bin/bash
# Full sweep over every integ.*.ts app (lists/all.txt), 8 workers, 120 s per-app timeout, per-app isolation.
#   bash run-all.sh [-j 8] [--force]      (resumable: apps with out-all/<id>/result.json are skipped)
# Then: classify.js -> all.json, summarize-all.js -> results/summary.json (+ results/tables.md).
# The pilot (run-pilot.sh, out/, out-classified.json) is untouched and stays reproducible.
set -eu
cd "$(dirname "$0")"
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
N="mise x node@22 -- node"
mkdir -p results
$N harness.js --list lists/all.txt --out out-all -j 8 --timeout 120 "$@" 2>&1 | tee results/run-all.log
$N classify.js out-all lists/all.txt --json all.json
$N summarize-all.js all.json results/missing-types.json > results/tables.md
