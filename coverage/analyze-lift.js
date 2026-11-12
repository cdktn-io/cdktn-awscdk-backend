#!/usr/bin/env node
/**
 * node analyze-lift.js <old all.json> <new all.json>  -> JSON on stdout: pass counts, first-error key ranking (new run,
 * baseline-OK failures only, grouped by kind) and the outcome of every app whose static blockers in the old run were
 * only lifted types (CodeBuild Project, CloudFront Distribution, Cognito UserPool, EKS Nodegroup).
 */
const fs = require('fs');
const LIFTED = ['AWS::CodeBuild::Project', 'AWS::CloudFront::Distribution', 'AWS::Cognito::UserPool', 'AWS::EKS::Nodegroup'].map(t => `type:${t}`);
const [oldF, newF] = process.argv.slice(2);
const A = JSON.parse(fs.readFileSync(oldF, 'utf8')).apps; const B = new Map(JSON.parse(fs.readFileSync(newF, 'utf8')).apps.map(a => [a.id, a]));
const count = apps => apps.reduce((c, a) => ((c[a.outcome] = (c[a.outcome] || 0) + 1), c), {});
const kind = k => !k ? 'none'
  : k.startsWith('type:') ? 'missing type'
  : /export|importvalue/i.test(k) ? 'Export/ImportValue'
  : /updatepolicy|creationpolicy/i.test(k) ? 'UpdatePolicy/CreationPolicy'
  : /docker/i.test(k) ? 'Docker assets'
  : 'other';
const failing = [...B.values()].filter(a => a.outcome !== 'pass' && a.outcome !== 'baseline-failure');
const byKey = {}; const byKind = {};
for (const a of failing) { byKey[a.key] = (byKey[a.key] || 0) + 1; byKind[kind(a.key)] = (byKind[kind(a.key)] || 0) + 1; }
const msg = x => (x.error && x.error.message || '').split('\n')[0].slice(0, 200);
const soleLifted = A.filter(a => a.outcome !== 'pass' && a.outcome !== 'baseline-failure'
  && (a.staticBlockers || []).length > 0 && a.staticBlockers.every(b => LIFTED.includes(b)))
  .map(a => { const b = B.get(a.id); return { id: a.id, was: a.staticBlockers, wasKey: a.key, now: b.outcome, key: b.key, msg: b.outcome === 'pass' ? undefined : msg(b) }; });
const firstLifted = A.filter(a => a.outcome !== 'pass' && LIFTED.includes(a.key))
  .map(a => { const b = B.get(a.id); return { id: a.id, wasKey: a.key, now: b.outcome, key: b.key }; });
console.log(JSON.stringify({
  old: count(A), new: count([...B.values()]),
  firstErrorKinds: Object.entries(byKind).sort((x, y) => y[1] - x[1]),
  firstErrorKeysTop: Object.entries(byKey).sort((x, y) => y[1] - x[1]).slice(0, 25),
  soleLiftedBlocker: soleLifted,
  firstErrorWasLifted: firstLifted,
}, null, 1));
