#!/usr/bin/env bash
# One-time setup of the tier's ignored scratch area (emulator/.scratch): a -plugin-dir with real copies of the two
# providers (awscc 1.109.0, cfncompat 0.4.0-dev) for registry.terraform.io and registry.opentofu.org, and cdk-assets.
# PLUGIN_SRC: an existing plugin dir in -plugin-dir layout (default: the repository's plugins/, see README
# "Prerequisites"). Never writes outside the worktree; never touches ~/.terraformrc or the plugin cache.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="${PLUGIN_SRC:-$HERE/../plugins}"; DST="${T1_SCRATCH:-$HERE/.scratch}/plugins"
OSARCH="$(go env GOOS 2>/dev/null || uname -s | tr A-Z a-z)_$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')"
for host in registry.terraform.io registry.opentofu.org; do
  for p in "hashicorp/awscc/1.109.0/terraform-provider-awscc_v1.109.0" "cdktn-io/cfncompat/0.4.0-dev/terraform-provider-cfncompat_v0.4.0-dev"; do
    d="$DST/$host/$(dirname "$p")/$OSARCH"; mkdir -p "$d"
    f="$SRC/$host/$(dirname "$p")/$OSARCH/$(basename "$p")"
    [ -e "$f" ] || f="$SRC/registry.terraform.io/$(dirname "$p")/$OSARCH/$(basename "$p")"
    cp -L "$f" "$d/"
  done
done
find "$DST" -type f | sed "s|$DST/||"
[ -x "$HERE/node_modules/.bin/cdk-assets" ] || (cd "$HERE" && npm install --no-audit --no-fund)
