#!/bin/bash
# Usage: validate-nested.sh [probe outdir] — offline terraform + tofu validate of every nested-stack probe output
# (probes-nested.ts) and of app G's variants (out/g-*). Prints one line per case and tool.
set -u
cd "$(dirname "$0")"
P=${1:-out/probes/nested}
for d in "$P"/*/ out/g-ifs-only/ out/g-prod/ out/g-dev/; do
  d=${d%/}
  [ -d "$d/terraform/stacks" ] || continue
  n="nested-$(basename "$d")"
  ./validate.sh "$d" "$n" | grep -E "validate exit" | sed "s|^|$n |"
done
