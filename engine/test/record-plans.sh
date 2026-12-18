#!/usr/bin/env bash
# Records the plan JSON fixtures of plan.test.js with real terraform runs (`show -json` of saved plans).
#   record-plans.sh            terraform_data scenarios: create, no-op, update (sensitive), replace, delete, and the
#                              forget ones (lifecycle destroy = false) with terraform and tofu (*.tofu.plan.json). Offline.
#   record-plans.sh <port>     also the awscc IAM role scenarios, planned against a fresh local emulator on <port>
#                              (emulator/emu.sh); needs the awscc provider (registry, or TF_CLI_CONFIG_FILE's mirror).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/fixtures"; PORT=${1:-}
TF="mise x terraform@1.17.0 -- terraform"
export CHECKPOINT_DISABLE=1 TF_IN_AUTOMATION=1
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
mkdir -p "$OUT"

# $1 = the configuration (JSON), written as main.tf.json
cfg() { printf '%s\n' "$1" > "$W/main.tf.json"; }
plan() { (cd "$W" && $TF plan -input=false -out=p.tfplan "${@:2}" >/dev/null && $TF show -json p.tfplan) > "$OUT/$1.plan.json"; echo "recorded $1"; }
apply() { (cd "$W" && $TF apply -input=false -auto-approve "$@" >/dev/null); }

res() { # $1 = a's input, $2 = c's trigger, $3 = extra resources (JSON members, leading comma)
  cfg '{"variable":{"secret":{"type":"string","sensitive":true,"default":"s3cret-1"}},
"resource":{"terraform_data":{"a":{"input":"'"$1"'"},"c":{"triggers_replace":"'"$2"'"},"s":{"input":"${var.secret}"}'"$3"'}},
"output":{"plain":{"value":"${terraform_data.a.output}"},"secret":{"value":"${terraform_data.s.output}","sensitive":true}}}'
}
D=',"d":{"input":"gone-later"}'
res one t1 "$D"; (cd "$W" && $TF init -input=false >/dev/null)
plan create
apply
plan noop
res two t1 "$D"; plan update -var secret=s3cret-2
res one t2 "$D"; plan replace
res one t1 ""; plan delete
# a permission-carrying attribute (a trust policy document) inside a type that is not an IAM type
res one t1 "$D"',"r":{"input":{"assume_role_policy_document":"{\"Statement\":[]}"}}'; plan attribute-policy

# lifecycle destroy = false (retainPolicy forget), with each tool: a replacement forgets the old object, destroy forgets it
for T in terraform tofu; do
  F="$W/forget-$T"; mkdir -p "$F"; S=""; X="$TF"
  if [ $T = tofu ]; then S=.tofu; X="mise x opentofu@1.13.2 -- tofu"; fi
  kept() { printf '%s\n' '{"resource":{"terraform_data":{"kept":{"triggers_replace":"'"$1"'","lifecycle":[{"destroy":false}]},"other":{"input":"x"}}}}' > "$F/main.tf.json"; }
  fplan() { (cd "$F" && $X plan -input=false -out=p.tfplan "${@:2}" >/dev/null && $X show -json p.tfplan) > "$OUT/$1$S.plan.json"; echo "recorded $1$S"; }
  kept t1; (cd "$F" && $X init -input=false >/dev/null && $X apply -input=false -auto-approve >/dev/null)
  kept t2; fplan forget-replace
  kept t1; fplan forget-destroy -destroy
done

[ -n "$PORT" ] || exit 0
EMU="$HERE/../../emulator/emu.sh"
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT is busy" >&2; exit 2; fi
"$EMU" start "$PORT" >/dev/null; trap '"$EMU" stop "$PORT"; rm -rf "$W"' EXIT
CLI_CONFIG=${TF_CLI_CONFIG_FILE:-}
eval "$("$EMU" env "$PORT")"
[ -z "$CLI_CONFIG" ] || export TF_CLI_CONFIG_FILE="$CLI_CONFIG"
rm -rf "$W"/*; rm -rf "$W/.terraform" "$W/.terraform.lock.hcl"
E="\"endpoints\":{\"cloudcontrolapi\":\"$AWS_ENDPOINT_URL\",\"iam\":\"$AWS_ENDPOINT_URL\",\"sts\":\"$AWS_ENDPOINT_URL\"}"
ROLE='"awscc_iam_role":{"r":{"role_name":"cdk-engine-fixture","assume_role_policy_document":"{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"lambda.amazonaws.com\"},\"Action\":\"sts:AssumeRole\"}]}"}}'
cfg "{\"terraform\":{\"required_providers\":{\"awscc\":{\"source\":\"cdktn-io/awscc\",\"version\":\"~> 1.112\"}}},
\"provider\":{\"awscc\":[{\"region\":\"us-east-1\",$E}]},\"resource\":{$ROLE}}"
(cd "$W" && $TF init -input=false >/dev/null)
plan iam-create
apply
cfg "{\"terraform\":{\"required_providers\":{\"awscc\":{\"source\":\"cdktn-io/awscc\",\"version\":\"~> 1.112\"}}},
\"provider\":{\"awscc\":[{\"region\":\"us-east-1\",$E}]},\"resource\":{\"terraform_data\":{\"keep\":{\"input\":\"x\"}}}}"
plan iam-delete

# the Vpc showcase (app A, concrete) as synthesized by the bridge: 40 resources, none permission-related
rm -rf "$W"/* "$W/.terraform" "$W/.terraform.lock.hcl"
(cd "$HERE/../../bridge" && mise x node@22 -- node_modules/.bin/tsx run.ts a tf "$W/asm" concrete >/dev/null)
cp "$W"/asm/terraform/stacks/VpcApp/*.json "$W/"; rm -rf "$W/asm"
U=$AWS_ENDPOINT_URL
printf '%s\n' "{\"provider\":{\"awscc\":[{\"endpoints\":{\"cloudcontrolapi\":\"$U\",\"iam\":\"$U\",\"sts\":\"$U\"}}],\"cfncompat\":[{\"endpoints\":{\"ec2\":\"$U\",\"sts\":\"$U\"}}]}}" > "$W/emulator_override.tf.json"
(cd "$W" && $TF init -input=false >/dev/null)
plan vpc-create
