#!/bin/bash
# Usage: validate-round3.sh [probe outdir] — offline terraform + tofu validate of every round-3 probe case
# that synthesized (probes-round3.ts; a Stage case in assembly-*/). One line per case, stack and tool. PLUGIN_DIR defaults to ../plugins-lift.
set -u
. "$(dirname "$0")/providers.sh"
cd "$(dirname "$0")"
P=${1:-out/probes/round3}
PLUG=${PLUGIN_DIR:-$(cd .. && pwd)/plugins-lift}
export CHECKPOINT_DISABLE=1 TF_CLI_CONFIG_FILE=/dev/null
for d in "$P"/*/terraform/stacks/*/ "$P"/*/assembly-*/terraform/stacks/*/; do
  [ -d "$d" ] || continue
  d=${d%/}
  r=${d#"$P"/}; c=${r%%/*}; st=${d##*/}
  for TOOL in terraform tofu; do
    if [ $TOOL = terraform ]; then V="terraform@1.17.0"; else V="opentofu@1.13.2"; fi
    D=validate/r3-$c-$st-$TOOL; rm -rf "$D"; mkdir -p "$D"; cp "$d/cdk.tf.json" "$D/"
    ( cd "$D" && provider_init $TOOL $V -backend=false -input=false -no-color > init.log 2>&1; i=$?
      mise x $V -- $TOOL validate -no-color > validate.log 2>&1; v=$?
      echo "$c/$st $TOOL init $i validate $v$( [ $v = 0 ] || echo " :: $(grep -m1 -E 'Error' validate.log)")" )
  done
done
