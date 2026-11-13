#!/usr/bin/env node
/**
 * node analyze-round3.js <all-round3-legacy.json> <all-round3-integ.json>  -> JSON on stdout
 * The two context modes of the round-3 sweep side by side: outcome counts, apps that pass in one mode and not the
 * other (with the failing mode's first error), apps whose stock synth succeeds in only one mode, and the first-error
 * ranking of the baseline-OK apps that do not pass in each mode (grouped as analyze-round2.js groups them).
 */
const path = require('path');
const [legF, intF] = process.argv.slice(2);
const L = require(path.resolve(legF)).apps, I = require(path.resolve(intF)).apps;
const byId = a => Object.fromEntries(a.map(x => [x.id, x]));
const l = byId(L), i = byId(I);
const pass = a => !!a && a.outcome === 'pass';
const key = a => {
  const k = String(a.firstKeyMain ?? a.key ?? '?');
  if (k.startsWith('type:')) { return 'CloudFormation type absent from awscc'; }
  return k.replace(/\$\{Token\[[^\]]+\]\}/g, '${Token}').replace(/«[^»]+»\s*/, '').replace(/\('[^']+'\)/g, "('<stage>')").replace(/<path> \([A-Za-z0-9]+\)/, '<path> (<lid>)').slice(0, 110);
};
const first = a => (a.error?.message ?? a.key ?? '').split('\n')[0].replace(/~\/[^\s:)]*/g, '<path>').slice(0, 220);
const counts = apps => { const c = { apps: apps.length, baselineOk: 0 }; for (const a of apps) { c[a.outcome] = (c[a.outcome] ?? 0) + 1; if (a.cfnSynth) { c.baselineOk++; } } return c; };
const ranking = apps => { const r = {}; for (const a of apps.filter(x => x.cfnSynth && !pass(x))) { r[key(a)] = (r[key(a)] ?? 0) + 1; } return Object.entries(r).sort((x, y) => y[1] - x[1]); };
const ids = [...new Set([...Object.keys(l), ...Object.keys(i)])].sort();
const onlyLegacy = [], onlyInteg = [], baselineOnlyLegacy = [], baselineOnlyInteg = [];
for (const id of ids) {
  const a = l[id], b = i[id];
  if (pass(a) && !pass(b)) { onlyLegacy.push({ id, integ: b?.outcome, firstError: b ? first(b) : 'missing' }); }
  if (!pass(a) && pass(b)) { onlyInteg.push({ id, legacy: a?.outcome, firstError: a ? first(a) : 'missing' }); }
  if (a?.cfnSynth && !b?.cfnSynth) { baselineOnlyLegacy.push({ id, firstError: b ? first(b) : 'missing' }); }
  if (!a?.cfnSynth && b?.cfnSynth) { baselineOnlyInteg.push({ id, firstError: a ? first(a) : 'missing' }); }
}
const groupBy = (xs, f) => Object.entries(xs.reduce((m, x) => { (m[f(x)] ??= []).push(x.id); return m; }, {})).sort((a, b) => b[1].length - a[1].length).map(([k, v]) => ({ firstError: k, n: v.length, apps: v }));
const gkey = x => x.firstError.replace(/[0-9a-f]{8,}/g, '<h>').replace(/'[^']*'/g, "'…'").slice(0, 140);
console.log(JSON.stringify({
  legacy: counts(L), integ: counts(I),
  passOnlyLegacy: { n: onlyLegacy.length, byFirstError: groupBy(onlyLegacy, gkey) },
  passOnlyInteg: { n: onlyInteg.length, byFirstError: groupBy(onlyInteg, gkey) },
  stockSynthOnlyLegacy: { n: baselineOnlyLegacy.length, byFirstError: groupBy(baselineOnlyLegacy, gkey) },
  stockSynthOnlyInteg: { n: baselineOnlyInteg.length, byFirstError: groupBy(baselineOnlyInteg, gkey) },
  firstErrorRankingInteg: ranking(I),
  firstErrorRankingLegacy: ranking(L),
}, null, 1));
