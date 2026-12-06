#!/bin/bash
# Usage: validate3.sh <outdir> <name> — offline terraform + tofu validate of <outdir>/terraform/stacks/<one stack>/
# Like validate.sh, but copies the whole stack dir (apps D-F: asset manifests sit next to cdk.tf.json).
set -u
. "$(dirname "$0")/providers.sh"
OUT=$1; NAME=$2; HERE=$(cd "$(dirname "$0")" && pwd); PLUG=${PLUGIN_DIR:-$HERE/../plugins}
for TOOL in terraform tofu; do
  D=$HERE/validate3/$NAME-$TOOL; rm -rf "$D"; mkdir -p "$D"
  cp -R "$OUT"/terraform/stacks/*/. "$D/"
  if [ $TOOL = terraform ]; then V="terraform@1.17.0"; else V="opentofu@1.13.2"; fi
  ( cd "$D" && CHECKPOINT_DISABLE=1 provider_init $TOOL $V -backend=false -input=false -no-color > init.log 2>&1; echo "init exit $?" ;
    CHECKPOINT_DISABLE=1 mise x $V -- $TOOL validate -no-color > validate.log 2>&1; echo "$TOOL validate exit $?"; tail -n 30 validate.log )
done
