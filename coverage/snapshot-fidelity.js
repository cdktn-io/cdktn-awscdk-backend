#!/usr/bin/env node
/**
 * node snapshot-fidelity.js <harness out dir> [max apps]  -> JSON on stdout
 * How close the harness's STOCK CloudFormation synth (cfn.out/) is to the fork's committed integ snapshots
 * (<test>.js.snapshot/): every template of every app whose stock synth succeeded and that has a snapshot, Stage
 * assemblies included, compared after replacing 64-hex asset hashes by "H" (asset staging paths differ by machine).
 * A check on the harness's fidelity, not on the bridge. Needs COV_FORK.
 */
const fs = require('fs');
const path = require('path');
const [outDir, maxArg] = process.argv.slice(2);
const TESTROOT = path.join(process.env.COV_FORK, 'packages/@aws-cdk-testing/framework-integ/test');
const norm = t => JSON.stringify(t).replace(/[0-9a-f]{64}/g, 'H');
/** template files under an assembly dir, keyed by their path relative to it */
function templates(dir, rel = '', out = {}) {
  if (!fs.existsSync(dir)) { return out; }
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (f.startsWith('assembly-') && fs.statSync(p).isDirectory()) { templates(p, `${rel}${f}/`, out); continue; }
    if (f.endsWith('.template.json')) { out[rel + f] = p; }
  }
  return out;
}
const ids = fs.readdirSync(outDir).filter(d => fs.existsSync(path.join(outDir, d, 'result.json'))).sort();
const res = { apps: 0, appsAllEqual: 0, templates: 0, templatesEqual: 0, missingInHarness: 0, extraInHarness: 0, differing: [] };
for (const id of ids.slice(0, maxArg ? Number(maxArg) : undefined)) {
  const r = JSON.parse(fs.readFileSync(path.join(outDir, id, 'result.json'), 'utf8'));
  if (r.cfn?.exit !== 0) { continue; }
  const snap = path.join(TESTROOT, r.file.replace(/\.ts$/, '.js.snapshot'));
  if (!fs.existsSync(snap)) { continue; }
  const a = templates(snap), b = templates(path.join(outDir, id, 'cfn.out'));
  res.apps++;
  let all = true;
  for (const [k, p] of Object.entries(a)) {
    if (!b[k]) { res.missingInHarness++; all = false; continue; }
    res.templates++;
    if (norm(JSON.parse(fs.readFileSync(p, 'utf8'))) === norm(JSON.parse(fs.readFileSync(b[k], 'utf8')))) { res.templatesEqual++; } else { all = false; if (res.differing.length < 400) { res.differing.push(`${id}:${k}`); } }
  }
  for (const k of Object.keys(b)) { if (!a[k]) { res.extraInHarness++; all = false; } }
  if (all) { res.appsAllEqual++; }
}
console.log(JSON.stringify(res, null, 1));
