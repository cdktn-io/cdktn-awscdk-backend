#!/bin/bash
# Usage: run-nested.sh — synthesize app G (nested stacks, six conditions on nested parameters) in every variant plus the
# CloudFormation baseline, and print per condition how the bridge decided it. Outputs: out/g-<variant>/, out/g-cfn/.
set -u
cd "$(dirname "$0")"
export NODE_OPTIONS="--use-system-ca --max-old-space-size=8192 --preserve-symlinks"
TSX="mise x node@22 -- node_modules/.bin/tsx"
$TSX run.ts g cfn out/g-cfn unpinned > out/g-cfn.log 2>&1; echo "g cfn synth exit $?"
for v in unpinned ifs-only prod dev; do
  $TSX run.ts g tf "out/g-$v" "$v" > "out/g-$v.log" 2>&1; echo "g $v tf synth exit $?"
done
echo "unpinned: $(grep -m1 -o 'resource Condition [A-Za-z]* depends on deploy-time values ([^)]*))' out/g-unpinned.log)"
mise x node@22 -- node -e '
const fs = require("fs");
const cfn = fs.readdirSync("out/g-cfn").filter(f => f.endsWith(".nested.template.json")).map(f => JSON.parse(fs.readFileSync("out/g-cfn/" + f, "utf8")));
const conds = cfn.flatMap(t => Object.keys(t.Conditions ?? {}).map(c => {
  const gates = Object.entries(t.Resources).filter(([, r]) => r.Condition === c).map(([k, r]) => `gates ${r.Type} ${k}`);
  return [c, gates.length ? gates.join(", ") : "Fn::If"];
}));
const decided = v => { const t = fs.readFileSync(`out/g-${v}.log`, "utf8"); const j = JSON.parse(t.slice(t.indexOf("{\n"))); return Object.assign({}, ...Object.values(j.nestedReports).map(r => r.conditions ?? {})); };
const d = Object.fromEntries(["ifs-only", "prod", "dev"].map(v => [v, decided(v)]));
console.log(`${conds.length} conditions in the CloudFormation nested templates`);
console.log("condition | use | ifs-only (unpinned) | pinned prod | pinned dev");
for (const [c, use] of conds) { console.log([c, use, d["ifs-only"][c] ?? "(gates a resource: synth error unpinned)", d.prod[c], d.dev[c]].join(" | ")); }
'
