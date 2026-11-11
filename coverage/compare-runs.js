#!/usr/bin/env node
/**
 * node compare-runs.js <old all.json> <new all.json> [list]  -> per-app outcome transitions between two classified runs
 * (fixed = not pass -> pass, regressed = pass -> not pass, changed first-error key for apps failing in both).
 * With a list file, only those apps are compared.
 */
const fs = require('fs');
const load = f => new Map(JSON.parse(fs.readFileSync(f, 'utf8')).apps.map(a => [a.id, a]));
const [oldF, newF, listF] = process.argv.slice(2);
const A = load(oldF); const B = load(newF);
const only = listF ? new Set(fs.readFileSync(listF, 'utf8').split('\n').map(s => s.trim()).filter(Boolean).map(r => r.replace(/\.ts$/, '').replace(/\//g, '__'))) : null;
const out = { compared: 0, fixed: [], regressed: [], changedKey: [], missing: [] };
for (const [id, a] of A) {
  if (only && !only.has(id)) continue;
  const b = B.get(id);
  if (!b) { out.missing.push(id); continue; }
  out.compared++;
  const msg = x => (x.error && x.error.message || '').split('\n')[0].slice(0, 160);
  if (a.outcome !== 'pass' && b.outcome === 'pass') out.fixed.push({ id, was: a.key });
  else if (a.outcome === 'pass' && b.outcome !== 'pass') out.regressed.push({ id, now: b.key, outcome: b.outcome, msg: msg(b) });
  else if (a.outcome !== 'pass' && a.key !== b.key) out.changedKey.push({ id, was: a.key, now: b.key, outcome: b.outcome, msg: msg(b) });
}
console.log(JSON.stringify(out, null, 1));
