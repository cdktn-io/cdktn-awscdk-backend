#!/usr/bin/env bash
# End to end: `cdk deploy` through the CLI fork publishes a stack's assets before the engine applies it
# (emulator/apps/lambda-asset.ts: a Lambda from a file asset) against a fresh local emulator. No AWS account.
# The plugin is the packed engine installed into the project, as in run.sh; the app runs on the built backend
# (bridge/lib: `pnpm build` first).
#
# Usage: engine/e2e/assets.sh <outdir> [port=47812] [terraform|tofu] [file|image]
#   CDK_CLI          the CLI fork's packages/aws-cdk/bin/cdk, a build with asset publishing (required)
#   EMULATOR_IMAGE   default: the pin's EMULATOR_IMAGE_CDKTN (creates the function's IAM role for real)
#   docker login (the `image` variant) goes to <outdir>/docker-config, never ~/.docker
# Steps [expected exit]: deploy before the bootstrap bucket exists [1, nothing applied]; deploy [0] (`image`: [1], the
# emulator's repository URI has no port, so the push fails and nothing is applied); invoke the function; deploy again
# [0, nothing published]; destroy [0].
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
OUT=${1:?outdir}; PORT=${2:-47812}; TOOL=${3:-terraform}; VARIANT=${4:-file}
CDK_CLI=${CDK_CLI:?set CDK_CLI to packages/aws-cdk/bin/cdk of the CLI fork}
export EMULATOR_IMAGE=${EMULATOR_IMAGE:-$(sed -n 's/^EMULATOR_IMAGE_CDKTN=//p' "$REPO/emulator/emulator-image.env")}
EMU="$REPO/emulator/emu.sh"
rm -rf "$OUT"; mkdir -p "$OUT/logs" "$OUT/project" "$OUT/plugin-cache" "$OUT/docker-config"; OUT="$(cd "$OUT" && pwd)"
PROJECT="$OUT/project"

NODE=$(mise x node@22 -- which node)
case "$TOOL" in
  terraform) TFBIN=$(mise x terraform@1.17.0 -- which terraform) ;;
  tofu) TFBIN=$(mise x opentofu@1.13.2 -- which tofu) ;;
  *) echo "tool: terraform or tofu" >&2; exit 2 ;;
esac
export PATH="$(dirname "$NODE"):$PATH"

# the current docker context's endpoint, kept once DOCKER_CONFIG points at the private config
export DOCKER_HOST=${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT is busy" >&2; exit 2; fi
"$EMU" start "$PORT" > "$OUT/logs/emulator-start.log" 2>&1 || { cat "$OUT/logs/emulator-start.log" >&2; exit 2; }
trap '"$EMU" stop "$PORT"' EXIT
eval "$("$EMU" env "$PORT")"
unset TF_CLI_CONFIG_FILE
export CDK_DISABLE_CLI_TELEMETRY=true CDK_DISABLE_VERSION_CHECK=1 DOCKER_CONFIG="$OUT/docker-config"
case "$AWS_ENDPOINT_URL" in https://127.0.0.1:*) ;; *) echo "refusing: not the local emulator" >&2; exit 2 ;; esac

# the engine as a consumer installs it: its tarball, npm-installed in the project's node_modules, given to the CLI by absolute path
(cd "$REPO/engine" && pnpm pack --pack-destination "$OUT" > "$OUT/engine-pack.txt") && (cd "$PROJECT" && echo '{"private":true}' > package.json \
  && npm install --no-audit --no-fund --silent "$(tail -1 "$OUT/engine-pack.txt")") \
  || { echo "engine pack/install failed" >&2; exit 2; }
cat > "$PROJECT/cli.tfrc" <<EOF
disable_checkpoint = true
plugin_cache_dir = "$OUT/plugin-cache"
provider_installation {
  filesystem_mirror {
    path    = "$REPO/plugins"
    include = ["registry.terraform.io/cdktn-io/cfncompat", "registry.opentofu.org/cdktn-io/*"]
  }
  direct {
    exclude = ["registry.terraform.io/cdktn-io/cfncompat", "registry.opentofu.org/cdktn-io/*"]
  }
}
EOF
"$NODE" -e '
const [project, repo, bin, url, variant] = process.argv.slice(1);
const ep = (services) => ({ endpoints: Object.fromEntries(services.map(s => [s, url])) });
require("fs").writeFileSync(project + "/cdk.json", JSON.stringify({
  app: `node -r ${repo}/bridge/node_modules/tsx/dist/cjs/index.cjs -r ${repo}/emulator/lib/preload.js ${repo}/emulator/apps/lambda-asset.ts cdk.out ${variant}`,
  plugin: [`${project}/node_modules/@cdktn/awscdk-engine`],
  engines: { terraform: {
    binary: bin,
    cliConfigFile: "cli.tfrc",
    providerOverrides: {
      awscc: ep(["cloudcontrolapi", "iam", "sts"]),
      cfncompat: ep(["ec2", "lambda", "s3", "secretsmanager", "sns", "ssm", "sts"]),
    },
  } },
}, null, 1));' "$PROJECT" "$REPO" "$TFBIN" "$AWS_ENDPOINT_URL" "$VARIANT"

fail=0
check() { local mark=ok; [ "$3" = "$2" ] || { mark=UNEXPECTED; fail=1; }; echo "$1 exit=$3 want=$2 $mark" | tee -a "$OUT/steps.txt"; }
cdk() { local name=$1 want=$2; shift 2
  (cd "$PROJECT" && "$NODE" "$CDK_CLI" --no-notices "$@" < /dev/null > "$OUT/logs/$name.log" 2>&1)
  check "$name  cdk $*" "$want" $?; }
note() { echo "$*" | tee -a "$OUT/steps.txt"; }
functions() { aws lambda list-functions --query 'length(Functions)' --output text --no-cli-pager; }
BUCKET=cdk-hnb659fds-assets-000000000000-us-east-1
REPOSITORY=cdk-hnb659fds-container-assets-000000000000-us-east-1

cdk 01-deploy-no-bucket 1 deploy --require-approval never --no-rollback
note "01: $(grep -m1 -o "No bucket named [^.]*" "$OUT/logs/01-deploy-no-bucket.log"); engine workspace: $([ -d "$PROJECT/.cdk-engine" ] && echo created || echo none); functions: $(functions)"
aws s3api create-bucket --bucket "$BUCKET" --no-cli-pager > /dev/null
if [ "$VARIANT" = image ]; then
  aws ecr create-repository --repository-name "$REPOSITORY" --no-cli-pager > /dev/null
  cdk 02-deploy 1 deploy --require-approval never --no-rollback
  note "02: $(grep -m1 -oE 'docker push [^ ]+ exited with error code [0-9]+' "$OUT/logs/02-deploy.log"); functions: $(functions)"
else
  cdk 02-deploy 0 deploy --require-approval never --no-rollback --outputs-file outputs.json
  note "02: objects in bucket: $(aws s3api list-objects-v2 --bucket "$BUCKET" --query 'Contents[].Key' --output text --no-cli-pager)"
  FN=$("$NODE" -e 'console.log(require(process.argv[1]).LambdaAsset.FunctionName)' "$PROJECT/outputs.json")
  aws lambda invoke --function-name "$FN" --payload '{"value":"e2e"}' --cli-binary-format raw-in-base64-out \
    "$OUT/invoke.json" --no-cli-pager > "$OUT/logs/02-invoke.log" 2>&1
  note "02: invoke $FN: $(cat "$OUT/invoke.json" 2>/dev/null)"
  grep -q '"cli-published-asset"' "$OUT/invoke.json" 2>/dev/null || { note "02: UNEXPECTED invoke result"; fail=1; }
  cdk 03-deploy-again 0 deploy --require-approval never --no-rollback
  note "03: asset lines in the no-change deploy: $(grep -cE 'Building|Publishing' "$OUT/logs/03-deploy-again.log")"
fi
cdk 04-destroy 0 destroy --force
note "04: functions after destroy: $(functions)"
exit $fail
