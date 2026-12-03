#!/usr/bin/env bash
# Rebuild the pinned emulator image from the upstream signed RPM (emulator-image.env).
#   emulator/docker/build-image.sh                 # base: amazonlinux 2023-minimal (needs a registry pull)
#   BASE_IMAGE=aws-emulator:1.0.533 emulator/docker/build-image.sh   # any local amazonlinux 2023 image (no pull)
# Downloads the RPM on the host into a fresh temp dir, checks its sha256 against the pin, then `docker build`
# checks its signature against the AWS key. Tags EMULATOR_IMAGE; prints the new image id (it differs from
# EMULATOR_IMAGE_ID, which records the build the results were measured on).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
pin() { sed -n "s/^$1=//p" "$HERE/../emulator-image.env"; }
VERSION=$(pin EMULATOR_VERSION); IMAGE=$(pin EMULATOR_IMAGE); BASE_URL=$(pin EMULATOR_RPM_URL_BASE)
case "$(uname -m)" in arm64|aarch64) ARCH=aarch64; WANT=$(pin EMULATOR_RPM_SHA256_ARM64) ;; *) ARCH=x86_64; WANT=$(pin EMULATOR_RPM_SHA256_AMD64) ;; esac
CTX=$(mktemp -d); trap 'rm -rf "$CTX"' EXIT
URL="$BASE_URL/aws-emulator-$VERSION-1-$ARCH.rpm"
echo "downloading $URL"
curl -fsSL --retry 5 -o "$CTX/aws-emulator.rpm" "$URL"
GOT=$(shasum -a 256 "$CTX/aws-emulator.rpm" | cut -d' ' -f1)
[ "$GOT" = "$WANT" ] || { echo "sha256 mismatch: got $GOT, pinned $WANT" >&2; exit 1; }
echo "sha256 ok ($GOT)"
cp "$HERE/Dockerfile" "$HERE/aws-emulator-signing-key.asc" "$CTX/"
docker build --build-arg RPM_SIGNER_FINGERPRINT="$(pin EMULATOR_RPM_SIGNER_FINGERPRINT)" \
  ${BASE_IMAGE:+--build-arg BASE_IMAGE="$BASE_IMAGE"} -t "$IMAGE" "$CTX"
docker image inspect "$IMAGE" --format 'built {{.Id}}'
