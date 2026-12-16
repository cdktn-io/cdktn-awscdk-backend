#!/bin/bash
# Usage: e2e-retain-forget.sh — what lifecycle { destroy = false } (retainPolicy forget) does on each tool, with local
# terraform_data resources only (no provider, no AWS): which releases accept it, replacement through a saved plan,
# the engine's destroy path (plan -destroy -out, apply of that plan) and removal from the configuration.
# Recorded output: evidence/retain/e2e-retain-forget.txt. Every version runs through mise.
set -u
export CHECKPOINT_DISABLE=1 TF_IN_AUTOMATION=1 TF_CLI_CONFIG_FILE=/dev/null
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
bin() { case $1 in terraform@*) echo "mise x $1 -- terraform" ;; *) echo "mise x $1 -- tofu" ;; esac; }
KEPT='"kept":{"input":"kept","triggers_replace":["${var.v}"],"lifecycle":[{"destroy":false}]}'
OTHER='"other":{"input":"other","triggers_replace":["${var.v}"]}'
cfg() { printf '{"variable":{"v":{"default":"1"}},"resource":{"terraform_data":{%s}}}\n' "$1" > "$W/main.tf.json"; }
fresh() { rm -rf "$W"/* "$W"/.terraform*; cfg "$KEPT,$OTHER"; }
actions() { $1 show -json "$2" | node -e 'const p=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log((p.resource_changes||[]).map(r=>`${r.address} ${r.change.actions.join("+")}${r.action_reason?` (${r.action_reason})`:""}`).join("; "))'; }
first_error() { grep -m1 -A3 -E '^(│ )?Error' | sed -E 's/^│ ?//' | tr '\n' ' ' | sed -E 's/  +/ /g; s/ $//' | cut -c1-170; }
state() { $1 state list 2>/dev/null | tr '\n' ' '; }

echo "# 1. lifecycle { destroy = false } on a resource: validate"
for v in terraform@1.15.9 terraform@1.16.1 terraform@1.17.0 opentofu@1.9.3 opentofu@1.12.3 opentofu@1.12.4 opentofu@1.13.2; do
  X=$(bin $v); fresh
  (cd "$W" && $X init -input=false -no-color >/dev/null 2>&1; $X validate -no-color > out.txt 2>&1; c=$?; echo "$v validate $c$( [ $c = 0 ] || echo " :: $(first_error < out.txt)")")
done

echo "# 2. replacement (triggers_replace changes) through a saved plan, as the engine deploys"
for v in terraform@1.17.0 opentofu@1.12.3 opentofu@1.12.4 opentofu@1.13.2; do
  X=$(bin $v); fresh
  (cd "$W" && $X init -input=false >/dev/null 2>&1 && $X apply -auto-approve -input=false >/dev/null
   $X plan -input=false -no-color -var v=2 -out=p.tfplan > out.txt 2>&1; c=$?
   if [ $c != 0 ]; then echo "$v plan -out $c :: $(first_error < out.txt)"; exit 0; fi
   echo "$v plan -out 0 :: $(actions "$X" p.tfplan)"
   $X apply -input=false -no-color p.tfplan > out.txt 2>&1; echo "$v apply $? :: $(grep -m1 'Apply complete' out.txt) state: $(state "$X")")
done

echo "# 3. destroy as the engine runs it: plan -destroy -out, then apply of that plan"
for run in terraform@1.17.0: opentofu@1.12.4: opentofu@1.13.2: opentofu@1.12.4:-suppress-forget-errors opentofu@1.13.2:-suppress-forget-errors; do
  v=${run%%:*}; flag=${run#*:}; X=$(bin $v); fresh
  (cd "$W" && $X init -input=false >/dev/null 2>&1 && $X apply -auto-approve -input=false >/dev/null
   $X plan -input=false -destroy -out=d.tfplan >/dev/null 2>&1; echo "$v plan -destroy $? :: $(actions "$X" d.tfplan)"
   $X apply -input=false -no-color $flag d.tfplan > out.txt 2>&1; c=$?
   echo "$v apply${flag:+ $flag} $c :: $( [ $c = 0 ] && grep -m1 'Apply complete' out.txt || first_error < out.txt) state: $(state "$X")")
done

echo "# 4. the resource removed from the configuration, then plan and apply"
for v in terraform@1.17.0 opentofu@1.13.2; do
  X=$(bin $v); fresh
  (cd "$W" && $X init -input=false >/dev/null 2>&1 && $X apply -auto-approve -input=false >/dev/null
   cfg "$OTHER"; $X plan -input=false -out=r.tfplan >/dev/null 2>&1; echo "$v plan $? :: $(actions "$X" r.tfplan)"
   $X apply -input=false -no-color r.tfplan > out.txt 2>&1; echo "$v apply $? :: $(grep -m1 'Apply complete' out.txt)")
done
