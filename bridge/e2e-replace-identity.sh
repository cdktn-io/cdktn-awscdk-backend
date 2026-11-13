#!/bin/bash
# Usage: e2e-replace-identity.sh [src dir ...] (default: src.pre-r3 src) — the ReplacingUpdate trigger end to end on
# an all-terraform_data stand-in (e2e-standin.js; local state, no provider, no AWS), with terraform and tofu, for the
# bridge output of each src dir. App: e2e-trigger-app.ts, synthesized with user data text v1 and v2. Steps:
#   apply v1, re-plan (expect no changes);
#   svc_count=2  an unrelated change (expect only the service);
#   cr_gen=2     a custom resource updates: its output is unknown at plan and resolves to the same value
#                (expect: the group is NOT replaced; src.pre-r3 replaced the group and its dependents);
#   sg_gen=2     the instance security group is replaced (expect: the group is replaced, as CloudFormation would);
#   v2 config    the user data literal changes (expect: the group and its dependents are replaced);
# each followed by its apply and an empty re-plan. Prints the planned actions per step.
set -u
cd "$(dirname "$0")"
export CHECKPOINT_DISABLE=1 TF_CLI_CONFIG_FILE=/dev/null TF_IN_AUTOMATION=1
export NODE_OPTIONS="--use-system-ca --max-old-space-size=8192 --preserve-symlinks"
TSX="mise x node@22 -- node_modules/.bin/tsx"; NODE="mise x node@22 -- node"
acts() { $T show -json "$1" | $NODE -e '
  const p = JSON.parse(require("fs").readFileSync(0, "utf8"));
  for (const r of p.resource_changes) { const a = r.change.actions.join(","); if (a !== "no-op") console.log("    " + r.address + " " + a + (r.action_reason ? " (" + r.action_reason + ")" : "")); }'; }
step() { # step <label> <vars>
  $T plan $2 -out=p -input=false -no-color > "plan-$1.log" 2>&1; echo "  [$1] plan exit $?"; grep -m3 -A3 Error "plan-$1.log"
  [ -f p ] && acts p
  $T apply -auto-approve -input=false -no-color p > "apply-$1.log" 2>&1; echo "  [$1] apply exit $?"; grep -m2 -A4 Error "apply-$1.log"; rm -f p
  $T plan -detailed-exitcode $2 -input=false -no-color > "replan-$1.log" 2>&1; echo "  [$1] re-plan exit $? (0 = no changes)"
}
SRCS=${*:-src.pre-r3 src}
for SRC in $SRCS; do
  for U in v1 v2; do $TSX e2e-trigger-app.ts "$SRC" "out/e2e-identity/$SRC-$U" "$U" > /dev/null 2>&1 || { echo "synth $SRC $U failed"; exit 1; }; done
  for TOOL in terraform tofu; do
    if [ $TOOL = terraform ]; then V="terraform@1.17.0"; else V="opentofu@1.13.2"; fi
    T="mise x $V -- $TOOL"
    D=validate/e2e-identity-$SRC-$TOOL; rm -rf "$D"; mkdir -p "$D"
    echo "== $SRC $TOOL"
    for U in v1 v2; do $NODE e2e-standin.js "out/e2e-identity/$SRC-$U/terraform/stacks/S/cdk.tf.json" "$D/$U.tf.json.txt" || exit 1; done
    (
      cd "$D"
      cp v1.tf.json.txt main.tf.json
      $T init -input=false -no-color > init.log 2>&1 || { echo "$TOOL init failed"; tail -5 init.log; exit 1; }
      $T validate -no-color > validate.log 2>&1; echo "  validate: $?"
      $T apply -auto-approve -input=false -no-color > apply-v1.log 2>&1; echo "  apply v1: exit $?"; grep -m3 Error apply-v1.log
      $T plan -detailed-exitcode -input=false -no-color > replan-v1.log 2>&1; echo "  re-plan v1: exit $? (0 = no changes)"
      step svc_count=2 "-var svc_count=2"
      step cr_gen=2 "-var svc_count=2 -var cr_gen=2"
      step sg_gen=2 "-var svc_count=2 -var cr_gen=2 -var sg_gen=2"
      cp v2.tf.json.txt main.tf.json
      step v2-config "-var svc_count=2 -var cr_gen=2 -var sg_gen=2"
    )
  done
done
