#!/bin/bash
# Usage: e2e-managed-policy-destroy.sh [terraform|tofu] — LIVE: creates IAM roles and managed policies (no permissions
# that can act) with the AWS credentials in the environment, AWS_REGION (default us-east-1), local state. Needs a human
# go-ahead. App: e2e-managed-policy-app.ts. Steps: apply; an empty re-plan; a changed policy Description (create-only)
# replaces the policy create_before_destroy, then another empty re-plan; destroy as the engine runs it (plan -destroy
# -out, apply) must exit 0 without a manual detach; then `aws iam get-policy` must fail for every policy ARN seen.
set -u
cd "$(dirname "$0")"
. ./providers.sh
TOOL=${1:-terraform}
if [ "$TOOL" = terraform ]; then V="terraform@1.17.0"; else V="opentofu@1.13.2"; fi
PLUG=${PLUGIN_DIR:-$(cd .. && pwd)/plugins}
export CHECKPOINT_DISABLE=1 TF_IN_AUTOMATION=1 AWS_REGION=${AWS_REGION:-us-east-1} AWS_PAGER=
aws sts get-caller-identity > /dev/null 2>&1 || { echo "no AWS credentials in the environment" >&2; exit 2; }
W=$PWD/out/e2e-managed-policy-$TOOL; rm -rf "$W"; mkdir -p "$W/run"
T="mise x $V -- $TOOL"; rc=0
synth() {
  mise x node@22 -- node_modules/.bin/tsx e2e-managed-policy-app.ts lib "$W/synth-$1" "$1" > "$W/synth-$1.log" 2>&1 || { echo "synth $1 failed"; exit 1; }
  cp "$W/synth-$1/terraform/stacks/Mp/cdk.tf.json" "$W/run/"
}
# every managed policy ARN in the state, appended to arns.txt (the replaced one stays listed)
arns() { $T show -json | mise x node@22 -- node -e '
  const s = JSON.parse(require("fs").readFileSync(0, "utf8"));
  for (const r of s.values?.root_module?.resources ?? []) if (r.type === "awscc_iam_managed_policy") console.log(r.values.policy_arn);' >> "$W/arns.txt"; }
actions() { $T show -json "$1" | mise x node@22 -- node -e '
  const p = JSON.parse(require("fs").readFileSync(0, "utf8"));
  for (const r of p.resource_changes) if (r.change.actions.join() !== "no-op") console.log("  " + r.address + " " + r.change.actions.join(",") + (r.action_reason ? " (" + r.action_reason + ")" : ""));'; }
check() { echo "$1: exit $2 (want $3) [$((SECONDS - LAST))s]"; LAST=$SECONDS; [ "$2" = "$3" ] || rc=1; }
order() { grep -E 'Creation complete|Destruction complete|Modifications complete' "$1" | sed -E 's/: (Creation|Destruction|Modifications) complete.*$/ \1/' | sed 's/^/  order: /'; }

synth v1
cd "$W/run"
provider_init $TOOL $V -input=false -no-color > init.log 2>&1 || { echo "$TOOL init failed"; exit 1; }
LAST=$SECONDS
$T apply -auto-approve -input=false -no-color > apply1.log 2>&1; check "apply v1" $? 0; arns
echo "  managed_policy_arns of the roles: $($T show -json | mise x node@22 -- node -e 'const s=JSON.parse(require("fs").readFileSync(0,"utf8")); console.log((s.values?.root_module?.resources??[]).filter(r=>r.type==="awscc_iam_role").map(r=>`${r.name}=${(r.values.managed_policy_arns??[]).length}`).join(" "))')"
$T plan -detailed-exitcode -input=false -no-color > replan1.log 2>&1; check "re-plan v1" $? 0
cd - > /dev/null; synth v2; cd "$W/run"; LAST=$SECONDS
$T plan -input=false -no-color -out=p2 > plan2.log 2>&1; check "plan v2" $? 0; actions p2 | tee actions2.txt
grep -q 'awscc_iam_managed_policy.Policy[^ ]* create,delete' actions2.txt; check "v2 replaces the policy create_before_destroy" $? 0
$T apply -input=false -no-color p2 > apply2.log 2>&1; check "apply v2 (replacement)" $? 0; order apply2.log; arns
$T plan -detailed-exitcode -input=false -no-color > replan2.log 2>&1; check "re-plan v2" $? 0
$T plan -destroy -input=false -no-color -out=d > plan-destroy.log 2>&1; check "plan -destroy" $? 0
$T apply -input=false -no-color d > destroy.log 2>&1; d=$?; check "destroy" $d 0; order destroy.log
[ $d = 0 ] || { grep -m3 'attached to entities' destroy.log; echo "left in state (detach by hand, then destroy again):"; $T state list; }
for a in $(sort -u "$W/arns.txt"); do
  aws iam get-policy --policy-arn "$a" > /dev/null 2>&1; g=$?
  echo "get-policy ${a##*/}: exit $g (want non-zero)"; [ $g != 0 ] || rc=1
done
exit $rc
