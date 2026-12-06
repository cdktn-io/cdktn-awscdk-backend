#!/bin/bash
# Usage: validate-signals.sh [probe outdir] — offline terraform + tofu validate of every signal probe case
# that synthesized (probes-signals.ts). One line per case and tool. PLUGIN_DIR defaults to ../plugins-lift; the
# signal cases pin cfncompat 0.4.0-dev.rfc008, so it must also hold that build (README, Signals).
set -u
. "$(dirname "$0")/providers.sh"
cd "$(dirname "$0")"
P=${1:-out/probes/signals}
PLUG=${PLUGIN_DIR:-$(cd .. && pwd)/plugins-lift}
export CHECKPOINT_DISABLE=1 TF_CLI_CONFIG_FILE=/dev/null
for d in "$P"/*/terraform/stacks/*/; do
  [ -d "$d" ] || continue
  d=${d%/}
  r=${d#"$P"/}; c=${r%%/*}
  # only cases the recorded probe outcome lists as synthesized (an outdir can keep a case the probe file later renamed)
  grep -q "^$c expect [A-Z]* OK " evidence/probes/probes-signals.txt || continue
  for TOOL in terraform tofu; do
    if [ $TOOL = terraform ]; then V="terraform@1.17.0"; else V="opentofu@1.13.2"; fi
    D=validate/sig-$c-$TOOL; rm -rf "$D"; mkdir -p "$D"; cp "$d/cdk.tf.json" "$D/"
    ( cd "$D" && provider_init $TOOL $V -backend=false -input=false -no-color > init.log 2>&1; i=$?
      mise x $V -- $TOOL validate -no-color > validate.log 2>&1; v=$?
      echo "$c $TOOL init $i validate $v$( [ $v = 0 ] || echo " :: $(grep -m1 -E 'Error' validate.log)")" )
  done
done
