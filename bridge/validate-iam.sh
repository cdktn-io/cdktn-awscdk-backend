#!/bin/bash
# Usage: validate-iam.sh [probe outdir] — offline terraform + tofu validate of every managed policy probe case
# (probes-iam.ts), with its settings files. One line per case, stack and tool. PLUGIN_DIR defaults to ../plugins.
set -u
. "$(dirname "$0")/providers.sh"
cd "$(dirname "$0")"
P=${1:-out/probes/iam}
PLUG=${PLUGIN_DIR:-$(cd .. && pwd)/plugins}
export CHECKPOINT_DISABLE=1 TF_CLI_CONFIG_FILE=/dev/null
for d in "$P"/*/terraform/stacks/*/; do
  [ -d "$d" ] || continue
  d=${d%/}
  r=${d#"$P"/}; c=${r%%/*}; st=${d##*/}
  for TOOL in terraform tofu; do
    if [ $TOOL = terraform ]; then V="terraform@1.17.0"; else V="opentofu@1.13.2"; fi
    D=validate/iam-$c-$st-$TOOL; rm -rf "$D"; mkdir -p "$D"; cp "$d"/cdk.tf.json "$d"/settings.*.json "$D/" 2>/dev/null
    ( cd "$D" && provider_init $TOOL $V -backend=false -input=false -no-color > init.log 2>&1; i=$?
      mise x $V -- $TOOL validate -no-color > validate.log 2>&1; v=$?
      echo "$c/$st $TOOL init $i validate $v$( [ $v = 0 ] || echo " :: $(grep -m1 -E 'Error' validate.log)")" )
  done
done
