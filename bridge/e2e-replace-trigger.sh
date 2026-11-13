#!/bin/bash
# Usage: e2e-replace-trigger.sh — applies the ReplacingUpdate stand-in (evidence/updatepolicy/replace-trigger, all
# terraform_data, local state, no provider, no AWS) with terraform and tofu: a re-plan is empty, a launch-template data
# change replaces the group create-before-destroy through the trigger, and the dependents with it. Prints the actions
# per resource and the apply order of the replace step.
set -u
cd "$(dirname "$0")"
export CHECKPOINT_DISABLE=1 TF_CLI_CONFIG_FILE=/dev/null TF_IN_AUTOMATION=1
for TOOL in terraform tofu; do
  if [ $TOOL = terraform ]; then V="terraform@1.17.0"; else V="opentofu@1.13.2"; fi
  T="mise x $V -- $TOOL"
  D=validate/e2e-rt-$TOOL; rm -rf "$D"; mkdir -p "$D"; cp evidence/updatepolicy/replace-trigger/main.tf.json "$D/"
  (
    cd "$D"
    $T init -input=false -no-color > init.log 2>&1 || { echo "$TOOL init failed"; exit 1; }
    $T apply -auto-approve -input=false -no-color > apply1.log 2>&1; echo "$TOOL apply v1: exit $?"
    $T plan -detailed-exitcode -input=false -no-color > replan.log 2>&1; echo "$TOOL re-plan v1: exit $? (0 = no changes)"
    $T plan -var user_data=v2 -out=p2 -input=false -no-color > plan2.log 2>&1
    $T show -json p2 | mise x node@22 -- node -e '
      const p = JSON.parse(require("fs").readFileSync(0, "utf8"));
      for (const r of p.resource_changes) console.log("  " + r.address + " " + r.change.actions.join(",") + (r.action_reason ? " (" + r.action_reason + ")" : ""));'
    $T apply -auto-approve -input=false -no-color p2 > apply2.log 2>&1; echo "$TOOL apply v2: exit $?"
    grep -E 'Creation complete|Destruction complete|Modifications complete' apply2.log | sed -E 's/: (Creation|Destruction|Modifications) complete.*$/ \1/' | sed 's/^/  order: /'
  )
done
