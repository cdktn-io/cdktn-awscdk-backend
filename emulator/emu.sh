#!/usr/bin/env bash
# Fresh emulator per test (a failed apply poisons destroy, so state is never reused).
#   emu.sh start <port>   start the pinned image with in-memory state; telemetry OFF, asserted from the startup log
#   emu.sh stop <port>    remove the container (and its CA/credentials dir)
#   emu.sh env <port>     print `export` lines that point the AWS CLI/SDKs/Terraform at it (never real AWS)
#   emu.sh stop-all       remove every container this tier started (name prefix bridge-t1-)
# docker run flags as TerraConstructs integ/common.mk (read-only rootfs, cap-drop, user mapping, health check).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRATCH="${T1_SCRATCH:-$HERE/.scratch}"
EHOME="$SCRATCH/home"
IMAGE="${EMULATOR_IMAGE:-$(sed -n 's/^EMULATOR_IMAGE=//p' "$HERE/emulator-image.env")}"
cmd=${1:?start|stop|env|stop-all}; PORT=${2:-}
name() { echo "bridge-t1-$PORT"; }
dir() { echo "$EHOME/.aws/emulator/$PORT"; }

case "$cmd" in
start)
  : "${PORT:?port}"
  mkdir -p "$EHOME/.aws/emulator"
  docker rm -f "$(name)" >/dev/null 2>&1 || true
  rm -rf "$(dir)"
  docker run -d --name "$(name)" --label bridge-t1=1 --memory=2g --memory-swap=2g \
    --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
    -p "127.0.0.1:$PORT:$PORT" --user "$(id -u):$(id -g)" \
    -e HOME="$EHOME" -e EMULATOR_TELEMETRY=off -e EMULATOR_HEALTHCHECK_PORT="$PORT" \
    -v "$EHOME/.aws/emulator:$EHOME/.aws/emulator" \
    "$IMAGE" -p "$PORT" --telemetry off >/dev/null
  for _ in $(seq 1 120); do
    if [ -f "$(dir)/ca.pem" ] && curl -sf --cacert "$(dir)/ca.pem" "https://127.0.0.1:$PORT/__admin/health" >/dev/null 2>&1; then
      # read the log once into a variable: `docker logs | grep -q` under pipefail fails on SIGPIPE
      startup=$(docker logs "$(name)" 2>&1)
      tline=$(printf '%s\n' "$startup" | grep -i 'telemetry' || true)
      case "$tline" in
        *"telemetry: disabled"*) ;;
        *) echo "telemetry is not reported disabled in the startup log; stopping: ${tline:-<no telemetry line>}" >&2
           docker rm -f "$(name)" >/dev/null; exit 1 ;;
      esac
      echo "ready https://127.0.0.1:$PORT ($IMAGE); startup log: $tline"
      exit 0
    fi
    sleep 0.5
  done
  echo "emulator on $PORT did not become healthy" >&2; docker logs "$(name)" 2>&1 | tail -20 >&2
  docker rm -f "$(name)" >/dev/null 2>&1 || true; exit 1 ;;
stop)
  : "${PORT:?port}"
  docker rm -f "$(name)" >/dev/null 2>&1 || true
  rm -rf "$(dir)" ;;
stop-all)
  ids=$(docker ps -aq --filter label=bridge-t1=1)
  [ -z "$ids" ] || docker rm -f $ids >/dev/null
  echo "removed $(echo $ids | wc -w | tr -d ' ') container(s)" ;;
env)
  : "${PORT:?port}"
  D=$(dir)
  mkdir -p "$SCRATCH"; : > "$SCRATCH/empty-aws-config"
  cat <<EOF
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_SECURITY_TOKEN AWS_PROFILE AWS_VAULT TF_PLUGIN_CACHE_DIR
export AWS_ENDPOINT_URL=https://127.0.0.1:$PORT
export AWS_CA_BUNDLE=$D/ca.pem NODE_EXTRA_CA_CERTS=$D/ca.pem
export AWS_SHARED_CREDENTIALS_FILE=$D/emulator_credentials AWS_CONFIG_FILE=$SCRATCH/empty-aws-config
export AWS_EC2_METADATA_DISABLED=true AWS_DISABLE_HOST_PREFIX_INJECTION=true
export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1
export TF_CLI_CONFIG_FILE=$SCRATCH/cli.tfrc CHECKPOINT_DISABLE=1 TF_IN_AUTOMATION=1
EOF
  ;;
*) echo "unknown command $cmd" >&2; exit 2 ;;
esac
