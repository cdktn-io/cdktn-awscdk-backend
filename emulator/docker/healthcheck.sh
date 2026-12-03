#!/bin/sh
# Health check (from TerraConstructs/aws-emulator-docker): the emulator serves HTTPS with a self-signed
# certificate it creates at start, so certificate verification is skipped; only the local health route is called.
set -eu
port="${EMULATOR_HEALTHCHECK_PORT:-9297}"
exec curl -fsSk --max-time 4 "https://127.0.0.1:${port}/__admin/health" -o /dev/null
