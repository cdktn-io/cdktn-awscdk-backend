#!/bin/bash
# RFC 008 bridge sweep (branch feat/rfc008-signals): the Auto Scaling and UpdatePolicy/CreationPolicy apps of the
# round-3 integ run (lists/updatepolicy-rfc009.txt, 89 apps) into out-rfc008-signals/ and all-rfc008-signals.json; `--drop`
# repeats it with the opt-in policy drop. PLUGIN_DIR must also hold cfncompat 0.4.0-dev.rfc008 and 0.4.0-dev.rfc009 (README "Signals").
set -eu
cd "$(dirname "$0")"
export PATH=~/.local/corepack-bin:$PATH NODE_OPTIONS="--use-system-ca --max-old-space-size=8192" COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export PLUGIN_DIR=${PLUGIN_DIR:?set PLUGIN_DIR to a plugin dir with cfncompat 0.4.0-dev and 0.4.0-dev.rfc008 (awscc comes from the Terraform registry)}
export NODE_PATH=${NODE_PATH:-$COV_FORK/node_modules}
N="mise x node@22 -- node"
S=rfc008-signals
if [ "${1:-}" = --drop ]; then shift; S=rfc008-signals-drop; export COV_CONTEXT='{"@cdktn/bridge:dropUnsupportedPolicies":true}'; fi
$N harness.js --list lists/updatepolicy-rfc009.txt --out out-$S -j 8 --timeout 120 --context integ "$@"
$N classify.js out-$S lists/updatepolicy-rfc009.txt --json all-$S.json
