// Usage: node plan-inspect.js plan/<dir>/plan.json — config-set attributes that are unknown at plan, data sources read, outputs
const p = require(require('path').resolve(process.argv[2]));
const cfg = {};
for (const r of p.configuration.root_module.resources || []) cfg[r.address] = Object.keys(r.expressions || {});
const unknownSet = {};
for (const rc of p.resource_changes) {
  if (rc.mode === 'data') continue;
  const keys = (cfg[rc.address.replace(/\[.*\]$/, '')] || []);
  const unk = keys.filter(k => rc.change.after_unknown && rc.change.after_unknown[k] === true);
  const partial = keys.filter(k => rc.change.after_unknown && typeof rc.change.after_unknown[k] === 'object' && JSON.stringify(rc.change.after_unknown[k]).includes('true'));
  if (unk.length || partial.length) unknownSet[rc.address] = { unknown: unk, partlyUnknown: partial };
}
const data = (p.prior_state?.values?.root_module?.resources || []).filter(r => r.mode === 'data').map(r => ({ address: r.address, values: Object.fromEntries(Object.entries(r.values).filter(([k]) => !/account|arn|stack_id/.test(k))) }));
const outs = Object.fromEntries(Object.entries(p.planned_values.outputs || {}).map(([k, v]) => [k, v.value === undefined ? '(known after apply)' : v.value]));
const actions = {}; for (const rc of p.resource_changes) { const a = rc.change.actions.join('+'); actions[a] = (actions[a] || 0) + 1; }
console.log(JSON.stringify({ actions, configAttrsUnknownAtPlan: unknownSet, dataSourcesRead: data, outputs: outs }, null, 1));
