#!/usr/bin/env bash
# End to end: the CDK CLI (the fork with deployment engines) and this engine plugin deploy the Vpc showcase (app A,
# concrete: 3 AZs, 1 NAT, 40 Terraform resources) against a fresh local emulator. No AWS account, no credentials.
# The plugin is the packed engine (`pnpm pack` in engine/), installed into the project; the app runs on the built backend
# (bridge/lib: `pnpm build` first).
#
# Usage: engine/e2e/run.sh <outdir> [port=47812] [terraform|tofu]
#   CDK_CLI            the CLI fork's packages/aws-cdk/bin/cdk (required)
#   EMULATOR_IMAGE     default: the pin's EMULATOR_IMAGE_CDKTN (emulator/emulator-image.env); EC2/VPC types are
#                      empty records on the stock pin
#   PLUGIN_CACHE_DIR   provider plugin cache (default <outdir>/plugin-cache)
# Steps (expected exit code in brackets): ls [0], ls --long [0], synth [0]; deploy with approval and no terminal [1];
# deploy at a terminal, approved [0]; deploy again (no changes) [0]; destroy at a terminal, approved [0]; then deploy
# interrupted with Ctrl-C during apply [1], lock and state checks, deploy again to finish [0], destroy --force [0].
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
OUT=${1:?outdir}; PORT=${2:-47812}; TOOL=${3:-terraform}
CDK_CLI=${CDK_CLI:?set CDK_CLI to packages/aws-cdk/bin/cdk of the CLI fork}
export EMULATOR_IMAGE=${EMULATOR_IMAGE:-$(sed -n 's/^EMULATOR_IMAGE_CDKTN=//p' "$REPO/emulator/emulator-image.env")}
EMU="$REPO/emulator/emu.sh"
rm -rf "$OUT"; mkdir -p "$OUT/logs"; OUT="$(cd "$OUT" && pwd)"
PROJECT="$OUT/project"; mkdir -p "$PROJECT"
CACHE=${PLUGIN_CACHE_DIR:-$OUT/plugin-cache}; mkdir -p "$CACHE"

# absolute binaries: no wrapper process between the terminal and the CLI, or between the engine and the tool
NODE=$(mise x node@22 -- which node)
case "$TOOL" in
  terraform) TFBIN=$(mise x terraform@1.17.0 -- which terraform) ;;
  tofu) TFBIN=$(mise x opentofu@1.13.2 -- which tofu) ;;
  *) echo "tool: terraform or tofu" >&2; exit 2 ;;
esac
export PATH="$(dirname "$NODE"):$PATH"

if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT is busy" >&2; exit 2; fi
"$EMU" start "$PORT" > "$OUT/logs/emulator-start.log" 2>&1 || { cat "$OUT/logs/emulator-start.log" >&2; exit 2; }
trap '"$EMU" stop "$PORT"' EXIT
eval "$("$EMU" env "$PORT")"
export CDK_DISABLE_CLI_TELEMETRY=true CDK_DISABLE_VERSION_CHECK=1

# the engine as a consumer installs it: its tarball, npm-installed in the project's node_modules, given to the CLI by absolute path
# (the CLI resolves plugins from its own location, engine/README.md)
(cd "$REPO/engine" && pnpm pack --pack-destination "$OUT" > "$OUT/engine-pack.txt") && (cd "$PROJECT" && echo '{"private":true}' > package.json \
  && npm install --no-audit --no-fund --silent "$(tail -1 "$OUT/engine-pack.txt")") \
  || { echo "engine pack/install failed" >&2; exit 2; }
# the project: cdk.json with the app, the plugin and the engine configuration (provider endpoints at the emulator)
cat > "$PROJECT/cli.tfrc" <<EOF
disable_checkpoint = true
plugin_cache_dir = "$CACHE"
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
const [project, repo, bin, url] = process.argv.slice(1);
const ep = (services) => ({ endpoints: Object.fromEntries(services.map(s => [s, url])) });
require("fs").writeFileSync(project + "/cdk.json", JSON.stringify({
  app: `${repo}/bridge/node_modules/.bin/tsx ${repo}/bridge/cli-app.ts a concrete`,
  plugin: [`${project}/node_modules/@cdktn/awscdk-engine`],
  engines: { terraform: {
    binary: bin,
    cliConfigFile: "cli.tfrc",
    providerOverrides: {
      awscc: ep(["cloudcontrolapi", "iam", "sts"]),
      cfncompat: ep(["ec2", "lambda", "s3", "secretsmanager", "sns", "ssm", "sts"]),
    },
  } },
}, null, 1));' "$PROJECT" "$REPO" "$TFBIN" "$AWS_ENDPOINT_URL"
WS="$PROJECT/.cdk-engine/terraform/000000000000/us-east-1/VpcApp"

fail=0
check() { # name expected-exit actual-exit
  local mark=ok; [ "$3" = "$2" ] || { mark=UNEXPECTED; fail=1; }
  echo "$1 exit=$3 want=$2 $mark" | tee -a "$OUT/steps.txt"
}
cdk() { # name expected-exit args... (no terminal)
  local name=$1 want=$2; shift 2
  (cd "$PROJECT" && "$NODE" "$CDK_CLI" --no-notices "$@" < /dev/null > "$OUT/logs/$name.log" 2>&1)
  check "$name  cdk $*" "$want" $?
}
tcdk() { # name expected-exit pty-drive-options... -- args... (at a terminal)
  local name=$1 want=$2; shift 2
  local opts=(); while [ "$1" != "--" ]; do opts+=("$1"); shift; done; shift
  (cd "$PROJECT" && python3 "$HERE/pty-drive.py" "${opts[@]}" "$OUT/logs/$name.log" "$NODE" "$CDK_CLI" --no-notices "$@")
  check "$name  (terminal ${opts[*]}) cdk $*" "$want" $?
}
tf() { (cd "$WS" && TF_CLI_CONFIG_FILE="$PROJECT/cli.tfrc" CHECKPOINT_DISABLE=1 "$TFBIN" "$@"); }
# what exists in the emulator's EC2 service (its own API), to see resources that state does not know about
inventory() {
  case "$AWS_ENDPOINT_URL" in https://127.0.0.1:*) ;; *) echo "refusing: not the local emulator" >&2; exit 2 ;; esac
  local q; q() { aws ec2 "$1" --query "length($2)" --output text --no-cli-pager 2>/dev/null || echo '?'; }
  echo "$1: emulator has vpcs=$(q describe-vpcs Vpcs) igws=$(q describe-internet-gateways InternetGateways) eips=$(q describe-addresses Addresses) nat=$(q describe-nat-gateways "NatGateways[?State!='deleted']")" | tee -a "$OUT/steps.txt"
}

inventory "00-before-deploy"
cdk 01-ls 0 ls
cdk 02-ls-long 0 ls --long
cdk 03-synth 0 synth
cdk 04-deploy-no-terminal 1 deploy --require-approval any-change --no-rollback
tcdk 05-deploy 0 --answer y -- deploy --require-approval any-change --no-rollback --outputs-file outputs.json
cdk 06-deploy-again 0 deploy --require-approval any-change --no-rollback
tf plan -detailed-exitcode -input=false -no-color > "$OUT/logs/07-replan.log" 2>&1; check "07-replan-direct (plan -detailed-exitcode in the workspace)" 0 $?
tcdk 08-destroy 0 --answer y -- destroy
echo "state after destroy: $(tf state list 2>/dev/null | wc -l | tr -d ' ') resources" | tee -a "$OUT/steps.txt"
inventory "08-after-destroy"

# Ctrl-C during apply: the engine forwards one SIGINT; terraform/tofu stops gracefully, saves state, releases the lock
tcdk 09-deploy-interrupted 1 --answer y --interrupt-on 'awscc_ec2_vpc\.[A-Za-z0-9]+: Creation complete' -- deploy --require-approval any-change --no-rollback
sleep 2
echo "lock file after interrupt: $(ls "$WS"/.terraform.tfstate.lock.info 2>/dev/null || echo none)" | tee -a "$OUT/steps.txt"
echo "processes still running in the workspace: $(lsof -t +d "$WS" 2>/dev/null | sort -u | wc -l | tr -d ' ')" | tee -a "$OUT/steps.txt"
echo "resources in state after interrupt: $(tf state list 2>/dev/null | tr '\n' ' ')" | tee -a "$OUT/steps.txt"
inventory "09-after-interrupt"
tf plan -detailed-exitcode -input=false -no-color -lock-timeout=0s > "$OUT/logs/10-plan-after-interrupt.log" 2>&1
check "10-plan-after-interrupt (2 = the rest still to create, and the state is not locked)" 2 $?
tcdk 11-deploy-resume 0 --answer y -- deploy --require-approval any-change --no-rollback
cdk 12-destroy-force 0 destroy --force
inventory "12-after-destroy (differences from 00 are resources the interrupted apply created outside state)"
cdk 13-destroy-again 0 destroy --force

echo "state files inside cdk.out: $(find "$PROJECT/cdk.out" -name '*.tfstate*' | wc -l | tr -d ' ')" | tee -a "$OUT/steps.txt"
cp "$PROJECT/outputs.json" "$OUT/" 2>/dev/null
exit $fail
