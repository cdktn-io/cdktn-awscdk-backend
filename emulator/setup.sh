#!/usr/bin/env bash
# One-time setup of the tier's ignored scratch area (emulator/.scratch) and cdk-assets (a workspace package). Plugin dir: cfncompat 0.4.0
# for both hosts, cdktn-io/awscc 1.112.1 for registry.opentofu.org only (tofu runs of this tier use -plugin-dir); terraform installs awscc
# from the Terraform registry (run.js). PLUGIN_SRC: a -plugin-dir layout holding those (default: the repository's plugins/,
# README "Prerequisites"). Never writes outside the worktree; never touches ~/.terraformrc or the plugin cache.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="${PLUGIN_SRC:-$HERE/../plugins}"; DST="${T1_SCRATCH:-$HERE/.scratch}/plugins"
OSARCH="$(go env GOOS 2>/dev/null || uname -s | tr A-Z a-z)_$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')"
rm -rf "$DST"
for hp in "registry.terraform.io cdktn-io/cfncompat/0.4.0/terraform-provider-cfncompat_v0.4.0" \
          "registry.opentofu.org cdktn-io/cfncompat/0.4.0/terraform-provider-cfncompat_v0.4.0" \
          "registry.opentofu.org cdktn-io/awscc/1.112.1/terraform-provider-awscc_v1.112.1"; do
  host=${hp%% *}; p=${hp#* }
  d="$DST/$host/$(dirname "$p")/$OSARCH"; mkdir -p "$d"
  f="$SRC/$host/$(dirname "$p")/$OSARCH/$(basename "$p")"
  [ -e "$f" ] || f="$SRC/registry.terraform.io/$(dirname "$p")/$OSARCH/$(basename "$p")"
  cp -L "$f" "$d/"
done
find "$DST" -type f | sed "s|$DST/||"
[ -x "$HERE/node_modules/.bin/cdk-assets" ] || pnpm --dir "$HERE/.." install --filter bridge-emulator-tier
