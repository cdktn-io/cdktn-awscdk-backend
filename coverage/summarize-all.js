#!/usr/bin/env node
/**
 * node summarize-all.js <all.json> <missing-types.json-out>   -> markdown tables on stdout, results/summary.json on disk
 * Inputs: classify.js output over lists/all.txt; lists/awscc-1.109.0-resources.txt (names of every awscc resource, from
 * `terraform providers schema -json`); bridge/bridge-data/index.json.
 */
const fs = require('fs');
const path = require('path');
const { apps } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const INDEX = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'bridge', 'bridge-data', 'index.json'), 'utf8'));
const AWSCC = fs.readFileSync(path.join(__dirname, 'lists', 'awscc-1.109.0-resources.txt'), 'utf8').split('\n').filter(Boolean);
const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const usedTf = new Set(Object.values(INDEX.types).map(t => t.tfType));
const awsccByNorm = new Map(AWSCC.map(n => [norm(n.replace(/^awscc_/, '')), n]));
const pct = (n, d) => d ? `${n} (${(100 * n / d).toFixed(1)}%)` : '0';
const cnt = (m, k, n = 1) => { m[k] = (m[k] || 0) + n; };
const sortE = o => Object.entries(o).sort((a, b) => b[1] - a[1]);
const ex = (list, n = 2) => list.slice(0, n).map(a => a.id.replace(/__test__/, '/').replace(/__/g, '/').replace(/^aws-/, '')).join('; ');

const N = apps.length;
const baseOk = apps.filter(a => a.cfnSynth);
const pass = apps.filter(a => a.outcome === 'pass');
const passIgn = apps.filter(a => a.passIgnoreAssertion === 'yes');
const summary = { totals: {}, perModule: [], baseline: {}, blockers: [], missingTypes: [], bridgeDefects: [], timings: {}, other: {} };
const T = summary.totals;
T.apps = N; T.baselineOk = baseOk.length; T.baselineFail = N - baseOk.length;
T.pass = pass.length; T.synthOk = apps.filter(a => a.synth).length; T.validateOk = apps.filter(a => a.validate).length;
T.passIgnoreAssertion = passIgn.length;
T.passIgnoreAssertionIndeterminate = apps.filter(a => a.passIgnoreAssertion === 'indeterminate').length;
T.outcomes = {}; for (const a of apps) cnt(T.outcomes, a.outcome);
T.timeouts = apps.filter(a => a.outcome === 'timeout').length;

console.log('### Denominators and pass rates\n');
console.log('| Measure | Apps | % of all | % of baseline-OK |\n|---|---|---|---|');
const row = (n, k) => console.log(`| ${n} | ${k} | ${(100 * k / N).toFixed(1)}% | ${(100 * k / baseOk.length).toFixed(1)}% |`);
row('all integ apps', N); row('stock CFN synth OK (baseline)', baseOk.length); row('bridge synth OK', T.synthOk); row('whole app passes (synth + validate)', pass.length);
row('passes if the DeployAssert stack is ignored', passIgn.length);
console.log(`\nOutcomes: ${sortE(T.outcomes).map(([k, v]) => k + ' ' + v).join(', ')}; indeterminate (assertion-stack construct-time error): ${T.passIgnoreAssertionIndeterminate}`);

// per module
const mods = {}; for (const a of apps) (mods[a.module] ||= []).push(a);
console.log('\n### Per module (top 30 by app count)\n\n| Module | Apps | Baseline OK | Pass | Pass (ignore assertion) | Pass % of all | Pass % of baseline-OK |\n|---|---|---|---|---|---|---|');
for (const [m, l] of Object.entries(mods).sort((a, b) => b[1].length - a[1].length)) {
  const b = l.filter(x => x.cfnSynth).length, p = l.filter(x => x.outcome === 'pass').length, pi = l.filter(x => x.passIgnoreAssertion === 'yes').length;
  summary.perModule.push({ module: m, apps: l.length, baselineOk: b, pass: p, passIgnoreAssertion: pi });
}
for (const r of summary.perModule.slice(0, 30)) console.log(`| ${r.module} | ${r.apps} | ${r.baselineOk} | ${r.pass} | ${r.passIgnoreAssertion} | ${(100 * r.pass / r.apps).toFixed(0)}% | ${r.baselineOk ? (100 * r.pass / r.baselineOk).toFixed(0) + '%' : '-'} |`);

// baseline failures
const bf = {}; for (const a of apps.filter(x => !x.cfnSynth)) (bf[a.key] ||= []).push(a);
summary.baseline = Object.fromEntries(Object.entries(bf).map(([k, l]) => [k, { n: l.length, examples: l.slice(0, 2).map(x => x.id) }]));
console.log('\n### Baseline (stock CFN) failures\n\n| Reason | Apps | Examples |\n|---|---|---|');
for (const [k, l] of Object.entries(bf).sort((a, b) => b[1].length - a[1].length).slice(0, 14)) console.log(`| ${k.replace(/\|/g, '/').slice(0, 95)} | ${l.length} | ${ex(l)} |`);

// blockers
const failed = baseOk.filter(a => a.outcome !== 'pass');
const first = {}, any = {}, sole = {}, soleMain = {}, groupOf = {}, firstL = {};
for (const a of failed) {
  if (a.key) { cnt(first, a.key); (firstL[a.key] ||= []).push(a); groupOf[a.key] = a.group; }
  for (const k of a.blockersAll) cnt(any, k);
  if (a.blockersAll.length === 1) cnt(sole, a.blockersAll[0]);
  if (a.passIgnoreAssertion !== 'yes' && a.blockersMain.length === 1) cnt(soleMain, a.blockersMain[0]);
}
const keys = new Set([...Object.keys(first), ...Object.keys(any)]);
const blockRows = [...keys].map(k => ({ key: k, group: groupOf[k] || '', first: first[k] || 0, any: any[k] || 0, sole: sole[k] || 0, soleMainStack: soleMain[k] || 0, examples: (firstL[k] || []).slice(0, 2).map(x => x.id) }))
  .sort((a, b) => b.any - a.any || b.first - a.first);
summary.blockers = blockRows;
const byTypeFirst = blockRows.filter(r => r.key.startsWith('type:'));
const gbf = r => r.key;
console.log(`\n### Ranked blockers (denominator: ${failed.length} baseline-OK apps that did not pass)\n`);
console.log('(a) first error, (b) appears anywhere (static scan of the stock templates plus every recorded error), (c) sole blocker (b-set has exactly this one). Ranked by (b). Individual missing types are in their own table.\n');
console.log('| Blocker | Group | (a) first | (b) any | (c) sole | (c) sole, stack under test only |\n|---|---|---|---|---|---|');
const nontype = blockRows.filter(r => !r.key.startsWith('type:'));
const typeAgg = { first: 0, any: 0, sole: 0, soleMainStack: 0 };
for (const r of nontype.slice(0, 30)) console.log(`| ${r.key.replace(/\|/g, '/').slice(0, 100)} | ${r.group} | ${r.first} | ${r.any} | ${r.sole} | ${r.soleMainStack} |`);
const appsWithMissingType = failed.filter(a => a.blockersAll.some(k => k.startsWith('type:'))).length;
const appsFirstMissing = failed.filter(a => (a.key || '').startsWith('type:')).length;
const appsSoleMissing = failed.filter(a => a.blockersAll.length === 1 && a.blockersAll[0].startsWith('type:')).length;
console.log(`| (any missing CFN type, ${byTypeFirst.length} distinct) | cfn-type-missing | ${appsFirstMissing} | ${appsWithMissingType} | ${appsSoleMissing} | |`);

// missing types
const types = {};
for (const a of failed) for (const k of a.blockersAll) if (k.startsWith('type:')) { const t = k.slice(5); (types[t] ||= { any: [], first: 0, sole: 0, soleMain: 0, main: 0 }); types[t].any.push(a); }
for (const a of failed) { if ((a.key || '').startsWith('type:')) types[a.key.slice(5)].first++; if (a.blockersAll.length === 1 && a.blockersAll[0].startsWith('type:')) types[a.blockersAll[0].slice(5)].sole++; if (a.passIgnoreAssertion !== 'yes' && a.blockersMain.length === 1 && a.blockersMain[0].startsWith('type:')) types[a.blockersMain[0].slice(5)].soleMain++; }
function classifyType(t) {
  const [, svc, res] = t.split('::');
  if (INDEX.types[t]) return { cls: 'in-index', awscc: INDEX.types[t].tfType };
  const hit = awsccByNorm.get(norm(svc + res));
  if (hit) return { cls: usedTf.has(hit) ? 'in-awscc-used-by-other-type' : 'in-awscc-missing-from-bridge-data', awscc: hit };
  const near = AWSCC.filter(n => n.startsWith('awscc_' + norm(svc)) || norm(n).includes(norm(res).slice(0, 8))).slice(0, 4);
  return { cls: 'absent-from-awscc', awscc: null, near };
}
const missRows = Object.entries(types).map(([t, v]) => ({ type: t, ...classifyType(t), apps: v.any.length, first: v.first, sole: v.sole, soleMainStack: v.soleMain, examples: v.any.slice(0, 2).map(x => x.id) })).sort((a, b) => b.apps - a.apps);
summary.missingTypes = missRows;
fs.writeFileSync(process.argv[3] || 'missing-types.json', JSON.stringify(missRows, null, 1));
const byCls = {}; for (const r of missRows) { (byCls[r.cls] ||= { types: 0, apps: new Set() }).types++; }
for (const r of missRows) for (const a of types[r.type].any) byCls[r.cls].apps.add(a.id);
summary.missingTypeClasses = Object.fromEntries(Object.entries(byCls).map(([k, v]) => [k, { types: v.types, apps: v.apps.size }]));
console.log(`\n### CFN types absent from the bridge-data index (${missRows.length} types; classes: ${Object.entries(byCls).map(([k, v]) => `${k} ${v.types} types/${v.apps.size} apps`).join(', ')})\n`);
console.log('| CFN type | Class | awscc resource / nearest | Apps | First | Sole |\n|---|---|---|---|---|---|');
for (const r of missRows.slice(0, 30)) console.log(`| ${r.type} | ${r.cls} | ${r.awscc || (r.near || []).slice(0, 2).join(', ') || '-'} | ${r.apps} | ${r.first} | ${r.sole} |`);

// bridge defects and other non-engine groups
const defects = {};
for (const a of apps) for (const e of a.errors || []) {
  if (!['bridge-defect', 'generator-refusal', 'other', 'bridge-refusal'].includes(e.group)) continue;
  const k = e.group + ' | ' + e.key; const d = (defects[k] ||= { apps: new Map(), first: 0, message: e.message, frames: e.frames });
  d.apps.set(a.id, a); if (a.key === e.key) d.first++;
}
summary.bridgeDefects = Object.entries(defects).map(([k, d]) => ({ key: k, apps: d.apps.size, first: d.first, message: d.message, frames: d.frames, examples: [...d.apps.keys()].slice(0, 2) })).sort((a, b) => b.apps - a.apps);
console.log('\n### Bridge defects and other non-engine failures (every recorded error; group | normalised message)\n\n| Group / message | Apps | First | Examples |\n|---|---|---|---|');
for (const r of summary.bridgeDefects.slice(0, 25)) console.log(`| ${r.key.replace(/\|/g, '/').replace(/\//, '|').slice(0, 130)} | ${r.apps} | ${r.first} | ${r.examples.map(e => e.replace(/__test__/, '/').replace(/^aws-/, '').slice(0, 50)).join('; ')} |`);

// groups of first errors
const gr = {}; for (const a of failed) cnt(gr, a.group);
summary.firstErrorGroups = gr;
console.log('\nFirst-error groups: ' + sortE(gr).map(([k, v]) => `${k} ${v}`).join(', '));
const fa = failed.filter(a => a.firstErrorAssertion !== null);
summary.other.firstErrorInAssertionStack = fa.filter(a => a.firstErrorAssertion).length;
summary.other.failedAppsWithErrorInBothStackKinds = failed.filter(a => (a.errors || []).some(e => e.assertion) && (a.errors || []).some(e => !e.assertion)).length;
summary.other.failedAppsOnlyAssertionErrors = failed.filter(a => a.errors.length && a.errors.every(e => e.assertion) && !a.errors.some(e => e.uncaught)).length;
summary.other.failedAppsUncaughtErrors = failed.filter(a => (a.errors || []).some(e => e.uncaught)).length;

// timings
const ms = apps.map(a => a.ms.total).sort((a, b) => a - b), q = p => ms[Math.min(ms.length - 1, Math.floor(p * ms.length))];
summary.timings = { appsMsTotal: ms.reduce((a, b) => a + b, 0), meanMs: Math.round(ms.reduce((a, b) => a + b, 0) / ms.length), p50: q(0.5), p95: q(0.95), p99: q(0.99), max: ms[ms.length - 1], slowest: apps.slice().sort((a, b) => b.ms.total - a.ms.total).slice(0, 5).map(a => [a.id, a.ms.total]) };
const losses = {}; for (const a of pass) for (const l of new Set(a.losses)) cnt(losses, l);
summary.other.lossesInPassingApps = sortE(losses).slice(0, 10);
const rt = {}; for (const a of pass) for (const [t, n] of Object.entries(a.resources)) cnt(rt, t, n);
summary.other.passingResourceTypes = Object.keys(rt).length; summary.other.passingResources = Object.values(rt).reduce((a, b) => a + b, 0);
summary.other.passingDataSources = pass.reduce((s, a) => s + Object.values(a.dataSources).reduce((x, y) => x + y, 0), 0);
summary.other.validateFailures = apps.filter(a => a.outcome === 'validate-fail').length;
const feat = {}; // custom-resource / policy kinds seen in stock templates are in the raw results; counted by the caller
console.log('\nTimings (ms per app, 2 synth passes + validate): ' + JSON.stringify(summary.timings));
console.log('Other: ' + JSON.stringify(summary.other));
const RESULTS = process.env.COV_RESULTS || path.join(__dirname, 'results'); // COV_RESULTS: keep an earlier run's results
fs.mkdirSync(RESULTS, { recursive: true });
fs.writeFileSync(path.join(RESULTS, 'summary.json'), JSON.stringify(summary, null, 1));
