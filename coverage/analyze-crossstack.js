#!/usr/bin/env node
/**
 * node analyze-crossstack.js <out dir> <all.json> <old all.json>  -> JSON on stdout
 * Cross-stack edges in the emitted Terraform manifests (every terraform/manifest.json under cdk.out): stacks with imports, import
 * edges, and whether every edge's producer is among the consumer's recorded dependencies; the remote-state data sources
 * and outputs in the emitted cdk.tf.json; the bridge warnings about missing aws-cdk dependencies; and the outcome of the
 * apps whose lift-run error named an export after the bridge's internal reference text (ExportsOutputFnTf...).
 */
const fs = require('fs');
const path = require('path');
const [OUT, NEW, OLD] = process.argv.slice(2);
const apps = new Map(JSON.parse(fs.readFileSync(NEW, 'utf8')).apps.map(a => [a.id, a]));
const old = JSON.parse(fs.readFileSync(OLD, 'utf8')).apps;

const manifests = dir => {
  const out = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name === 'stacks' || e.name.startsWith('asset.')) continue; walk(p); }
    else if (e.name === 'manifest.json' && path.basename(d) === 'terraform') out.push(p);
  } };
  if (fs.existsSync(dir)) walk(dir);
  return out;
};

const r = { appsWithImports: 0, passingAppsWithImports: 0, stacksWithImports: 0, importEdges: 0, edgesWithDependency: 0, edgesWithoutDependency: [],
  remoteStateBackends: {}, outputsInProducers: 0, missingDependencyWarnings: [], bridgeTextExports: [], stockExportOutputsMatched: 0, stockExportOutputsMissing: [] };
for (const id of fs.readdirSync(OUT)) {
  let appEdges = 0;
  for (const mf of manifests(path.join(OUT, id, 'cdk.out'))) {
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    const byId = m.stacks || {};
    for (const [sid, s] of Object.entries(byId)) {
      const tfFile = path.join(path.dirname(mf), s.synthesizedStackPath);
      if (fs.existsSync(tfFile)) {
        const tf = JSON.parse(fs.readFileSync(tfFile, 'utf8'));
        for (const d of Object.values(tf.data?.terraform_remote_state || {})) r.remoteStateBackends[d.backend] = (r.remoteStateBackends[d.backend] || 0) + 1;
        r.outputsInProducers += Object.keys(tf.output || {}).filter(k => /^(Exports|Publish)Output/.test(k)).length;
      }
      if (!s.imports?.length) continue;
      r.stacksWithImports++;
      const producers = new Set(s.imports.map(i => i.producer));
      for (const p of producers) {
        r.importEdges++; appEdges++;
        // a dependency is the producer's construct path, whose last id is the hosted stack id (the producer may be
        // missing from the manifest when it failed: the shim leaves failed stacks out of HostedSynthesis)
        if (s.dependencies.some(d => d.split('/').pop() === p)) r.edgesWithDependency++;
        else r.edgesWithoutDependency.push(`${id}: ${sid} -> ${p}`);
      }
    }
  }
  // stock equivalence: every exported output of a stock template is a Terraform output of the same name in the bridge's
  // stack (top-level stacks the bridge emitted; a nested template's exports are <prefix>_<lid> and are not counted here)
  const cfnDir = path.join(OUT, id, 'cfn.out'); const tfStacks = path.join(OUT, id, 'cdk.out', 'terraform', 'stacks');
  if (fs.existsSync(cfnDir) && fs.existsSync(tfStacks)) {
    for (const f of fs.readdirSync(cfnDir).filter(x => x.endsWith('.template.json') && !x.endsWith('.nested.template.json'))) {
      const sid = f.replace('.template.json', ''); const tfFile = path.join(tfStacks, sid, 'cdk.tf.json');
      if (!fs.existsSync(tfFile)) continue;
      const outs = Object.entries(JSON.parse(fs.readFileSync(path.join(cfnDir, f), 'utf8')).Outputs || {}).filter(([, o]) => o.Export);
      const tfOut = JSON.parse(fs.readFileSync(tfFile, 'utf8')).output || {};
      for (const [lid] of outs) { if (lid in tfOut) r.stockExportOutputsMatched++; else r.stockExportOutputsMissing.push(`${id}: ${sid}.${lid}`); }
    }
  }
  if (appEdges) { r.appsWithImports++; if (apps.get(id)?.outcome === 'pass') r.passingAppsWithImports++; }
  const rep = path.join(OUT, id, 'tf.report.json');
  if (fs.existsSync(rep)) {
    const j = JSON.parse(fs.readFileSync(rep, 'utf8'));
    for (const [sid, s] of Object.entries(j.stacks || {})) for (const w of s.warnings || []) if (/recorded no stack dependency/.test(w)) r.missingDependencyWarnings.push(`${id}: ${sid}: ${w.replace(/^reads outputs of (\S+),.*/, 'reads $1')}`);
  }
}
for (const o of old) {
  if (!JSON.stringify(o.errors || []).includes('ExportsOutputFnTf')) continue;
  const n = apps.get(o.id);
  r.bridgeTextExports.push({ id: o.id, nested: (o.staticBlockers || []).includes('nested stacks'), now: n ? (n.outcome === 'pass' ? 'pass' : `${n.outcome}: ${n.key}`) : 'missing' });
}
r.bridgeTextExportsNested = r.bridgeTextExports.filter(x => x.nested);
r.bridgeTextExports = { total: r.bridgeTextExports.length, pass: r.bridgeTextExports.filter(x => x.now === 'pass').length };
console.log(JSON.stringify(r, null, 1));
