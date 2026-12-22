#!/bin/bash
# Usage: validate-updatepolicy.sh [probe outdir] — offline terraform + tofu validate of every update-policy probe case
# that synthesized (probes-updatepolicy.ts). One line per case and tool. PLUGIN_DIR defaults to ../plugins; the
# cases with cfncompat_autoscaling_update_policy pin cfncompat 0.4.0 like every other stack (docs/update-policy.md).
set -u
. "$(dirname "$0")/providers.sh"
cd "$(dirname "$0")"
P=${1:-out/probes/updatepolicy}
PLUG=${PLUGIN_DIR:-$(cd .. && pwd)/plugins}
export CHECKPOINT_DISABLE=1 TF_CLI_CONFIG_FILE=/dev/null
OK=$(mise x node@22 -- node -p "Object.entries(require('./evidence/probes/probes-updatepolicy.json')).filter(([, r]) => 'ok' in r).map(([n]) => n).join('\n')")
for d in "$P"/*/terraform/stacks/*/; do
  [ -d "$d" ] || continue
  d=${d%/}
  r=${d#"$P"/}; c=${r%%/*}
  # only cases the recorded probe outcome lists as synthesized (an outdir can keep a case the probe file later renamed)
  grep -qx -- "$c" <<< "$OK" || continue
  for TOOL in terraform tofu; do
    if [ $TOOL = terraform ]; then V="terraform@1.17.0"; else V="opentofu@1.13.2"; fi
    D=validate/up-$c-$TOOL; rm -rf "$D"; mkdir -p "$D"; cp "$d/cdk.tf.json" "$D/"
    ( cd "$D" && provider_init $TOOL $V -backend=false -input=false -no-color > init.log 2>&1; i=$?
      mise x $V -- $TOOL validate -no-color > validate.log 2>&1; v=$?
      echo "$c $TOOL init $i validate $v$( [ $v = 0 ] || echo " :: $(grep -m1 -E 'Error' validate.log)")" )
  done
done
