#!/usr/bin/env node
/** node summarize.js <classified.json> <ecs-list> <sample-list>  -> markdown tables on stdout */
const fs = require('fs');
const [,, jsonf, ecsf, samplef] = process.argv;
const { apps } = JSON.parse(fs.readFileSync(jsonf, 'utf8'));
const ids = f => new Set(fs.readFileSync(f, 'utf8').split('\n').map(s => s.trim()).filter(Boolean).map(s => s.replace(/\.ts$/, '').replace(/\//g, '__')));
const sets = { 'aws-ecs-patterns': ids(ecsf), 'sample': ids(samplef) };
const pct = (n, d) => d ? `${n} (${Math.round(100 * n / d)}%)` : '0';
console.log('| set | attempted | stock-CFN baseline ok | synth ok | validate ok | % of attempted (validate) | % of baseline-ok (validate) |\n|---|---|---|---|---|---|---|');
for (const [n, s] of Object.entries(sets)) {
  const a = apps.filter(x => s.has(x.id));
  const base = a.filter(x => x.cfnSynth).length, sy = a.filter(x => x.synth).length, va = a.filter(x => x.validate).length;
  console.log(`| ${n} | ${a.length} | ${base} | ${pct(sy, a.length)} | ${pct(va, a.length)} | ${Math.round(100 * va / a.length)}% | ${Math.round(100 * va / base)}% |`);
}
// taxonomy by first error
const groups = {};
for (const a of apps) { if (a.outcome === 'pass') continue; const k = a.group + ' | ' + a.key; (groups[k] ||= []).push(a); }
const failed = apps.filter(a => a.outcome !== 'pass');
// sole blockers: apps whose static blocker set is exactly one key
const sole = {}, any = {};
for (const a of apps.filter(x => x.cfnSynth && x.outcome !== 'pass')) {
  for (const b of a.staticBlockers) any[b] = (any[b] || 0) + 1;
  if (a.staticBlockers.length === 1) sole[a.staticBlockers[0]] = (sole[a.staticBlockers[0]] || 0) + 1;
}
console.log('\n| group | reason (first error) | apps | static: contain | static: sole | examples |\n|---|---|---|---|---|---|');
for (const [k, v] of Object.entries(groups).sort((a, b) => b[1].length - a[1].length)) {
  const [g, key] = k.split(' | ');
  const sk = key.replace(/^type:/, 'type:');
  console.log(`| ${g} | ${key} | ${v.length} | ${any[sk] ?? ''} | ${sole[sk] ?? ''} | ${v.slice(0, 2).map(x => x.id.replace(/__test__/, '/').replace(/^aws-/, '').slice(0, 55)).join('; ')} |`);
}
console.log('\nstatic blockers (cfn-ok apps that did not pass): contain / sole');
for (const [k, n] of Object.entries(any).sort((a, b) => b[1] - a[1])) console.log(`${n}\t${sole[k] || 0}\t${k}`);
console.log('\nfailed', failed.length, 'of', apps.length);
