#!/bin/bash
# Usage: validate-pipelines.sh [probe outdir] [app H outdir] — offline terraform + tofu validate of every stack directory
# of the pipelines probe cases that synthesized (probes-pipelines.ts) and of app H (apps/h-pipeline.ts), each Stage's
# stacks included. One line per case, stack and tool. The S3 backend is not initialized (-backend=false).
set -u
. "$(dirname "$0")/providers.sh"
cd "$(dirname "$0")"
P=${1:-out/probes/pipelines}; H=${2:-out/h}
PLUG=${PLUGIN_DIR:-$(cd .. && pwd)/plugins}
export CHECKPOINT_DISABLE=1 TF_CLI_CONFIG_FILE=/dev/null
OK=$(mise x node@22 -- node -p "Object.entries(require('./evidence/probes/probes-pipelines.json')).filter(([, r]) => 'ok' in r).map(([n]) => n).join('\n')")
for d in "$P"/*/terraform/stacks/*/ "$P"/*/assembly-*/terraform/stacks/*/ "$H"/terraform/stacks/*/ "$H"/assembly-*/terraform/stacks/*/; do
  [ -d "$d" ] || continue
  d=${d%/}; s=$(basename "$d")
  case "$d" in "$H"/*) c=app-h ;; *) r=${d#"$P"/}; c=${r%%/*} ;; esac
  # only cases the recorded probe outcome lists as synthesized (a refused case can leave a stack directory behind)
  [ $c = app-h ] || grep -qx -- "$c" <<< "$OK" || continue
  for TOOL in terraform tofu; do
    if [ $TOOL = terraform ]; then V="terraform@1.17.0"; else V="opentofu@1.13.2"; fi
    D=validate/pl-$c-$s-$TOOL; rm -rf "$D"; mkdir -p "$D"; cp "$d/cdk.tf.json" "$D/"
    ( cd "$D" && provider_init $TOOL $V -backend=false -input=false -no-color > init.log 2>&1; i=$?
      mise x $V -- $TOOL validate -no-color > validate.log 2>&1; v=$?
      echo "$c $s $TOOL init $i validate $v$( [ $v = 0 ] || echo " :: $(grep -m1 -E 'Error' validate.log)")" )
  done
done
