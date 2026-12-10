#!/usr/bin/env bash
# Packs the locally built, unpublished dependencies into local-packages/, where bridge/package.json installs them
# from (`file:` tarballs). Run it again after rebuilding any of them, then `pnpm install` at the repository root.
#
#   scripts/local-deps.sh [aws-cdk-lib] [cdktn] [awscc]     (default: all three)
#
#   AWS_CDK_FORK         aws-cdk fork checkout with aws-cdk-lib built (default: $COV_FORK)
#   AWS_CDK_LIB_VERSION  version written into the packed aws-cdk-lib (default: the fork's version.v2.json, as aws-cdk's
#                        own packaging aligns it; an in-tree build says 0.0.0, which no `^2` peer range accepts)
#   CDKTN_TARBALL        the patched cdktn core's npm tarball (cdk-terrain `pnpm package:js`:
#                        packages/cdktn/dist/js/cdktn@<version>.jsii.tgz)
#   CDKTN_AWSCC          cdktn-awscc checkout after `pnpm package --targets js` (dist/js/awscc@<version>.jsii.tgz);
#                        or CDKTN_AWSCC_TARBALL, the tarball itself
# Writes local-packages/aws-cdk-lib.tgz, cdktn.tgz and cdktn-awscc.tgz (names without `@`: macOS tar cannot open
# the originals by name).
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$REPO/local-packages"; mkdir -p "$DEST"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
NODE="mise x node@22 --"
want() { for w in "${ARGS[@]}"; do [ "$w" = "$1" ] && return 0; done; return 1; }
ARGS=("$@"); [ ${#ARGS[@]} -eq 0 ] && ARGS=(aws-cdk-lib cdktn awscc)
version_of() { tar -xzOf "$1" package/package.json | $NODE node -e 'const p=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(p.name+"@"+p.version)'; }

if want aws-cdk-lib; then
  FORK="${AWS_CDK_FORK:-${COV_FORK:-}}"
  [ -n "$FORK" ] || { echo "set AWS_CDK_FORK (or COV_FORK) to the aws-cdk fork checkout" >&2; exit 2; }
  LIB="$FORK/packages/aws-cdk-lib"
  [ -f "$LIB/index.js" ] || { echo "$LIB has no build (index.js): build aws-cdk-lib first" >&2; exit 2; }
  VERSION="${AWS_CDK_LIB_VERSION:-$($NODE node -p "require('$FORK/version.v2.json').version")}"
  # npm pack: the fork is a yarn/lerna monorepo, not ours; --ignore-scripts: its lifecycle scripts belong to its build
  (cd "$WORK" && $NODE npm pack "$LIB" --ignore-scripts --silent > pack.out)
  mkdir "$WORK/x" && tar -xzf "$WORK/$(tail -1 "$WORK/pack.out")" -C "$WORK/x"
  $NODE node -e 'const f=process.argv[1],p=require(f);p.version=process.argv[2];require("fs").writeFileSync(f,JSON.stringify(p,null,2)+"\n")' "$WORK/x/package/package.json" "$VERSION"
  # no AppleDouble `._*` entries (macOS tar adds them for extended attributes): they would land in asset directories
  # copied out of the package (custom resource handlers) and change their hashes
  COPYFILE_DISABLE=1 tar --no-xattrs -czf "$DEST/aws-cdk-lib.tgz" -C "$WORK/x" package
  if tar -tzf "$DEST/aws-cdk-lib.tgz" | grep -q '/\._'; then echo "aws-cdk-lib.tgz has ._ entries" >&2; exit 1; fi
  echo "aws-cdk-lib: $(version_of "$DEST/aws-cdk-lib.tgz") from $FORK ($(git -C "$FORK" rev-parse --short HEAD 2>/dev/null || echo '?'))"
fi

if want cdktn; then
  [ -n "${CDKTN_TARBALL:-}" ] || { echo "set CDKTN_TARBALL to the patched cdktn tarball" >&2; exit 2; }
  cp "$CDKTN_TARBALL" "$DEST/cdktn.tgz"
  echo "cdktn: $(version_of "$DEST/cdktn.tgz")"
fi

if want awscc; then
  TGZ="${CDKTN_AWSCC_TARBALL:-}"
  if [ -z "$TGZ" ]; then
    [ -n "${CDKTN_AWSCC:-}" ] || { echo "set CDKTN_AWSCC (cdktn-awscc checkout) or CDKTN_AWSCC_TARBALL" >&2; exit 2; }
    TGZ="$(ls "$CDKTN_AWSCC"/dist/js/awscc@*.jsii.tgz 2>/dev/null | head -1)"
    [ -n "$TGZ" ] || { echo "no dist/js/awscc@*.jsii.tgz in $CDKTN_AWSCC: run \`pnpm package --targets js\` there" >&2; exit 2; }
  fi
  cp "$TGZ" "$DEST/cdktn-awscc.tgz"
  tar -tzf "$DEST/cdktn-awscc.tgz" package/bridge-data/index.json > /dev/null 2>&1 \
    || echo "warning: $TGZ ships no bridge data (package/bridge-data/): set CDKTN_AWSCC_BRIDGE_DATA when running the bridge" >&2
  echo "@cdktn/awscc: $(version_of "$DEST/cdktn-awscc.tgz")"
fi
