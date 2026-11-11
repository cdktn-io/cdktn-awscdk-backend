#!/bin/bash
# One command: select apps, run the harness, classify, print the summary tables.
#   bash run-pilot.sh [-j 8] [--force]          (resumable: finished apps are skipped unless --force)
# Needs: mise (node@22, terraform@1.17.0), the seam fork built at $COV_FORK, bridge deps installed. No AWS access is used.
set -eu
cd "$(dirname "$0")"
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
N="mise x node@22 -- node"
$N select.js
cat lists/ecs-patterns.txt lists/sample.txt > lists/pilot.txt
$N harness.js --list lists/pilot.txt --out out "$@"
$N classify.js out lists/pilot.txt --json out-classified.json
$N summarize.js out-classified.json lists/ecs-patterns.txt lists/sample.txt | tee summary.md
