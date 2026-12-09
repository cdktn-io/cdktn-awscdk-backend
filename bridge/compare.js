// Usage: node compare.js <name> <stackId> — CFN template (default backend) vs cdk.tf.json (cdktn backend)
const fs = require('fs');
const [name, stackId] = process.argv.slice(2);
const cfn = JSON.parse(fs.readFileSync(`out/${name}-cfn/${stackId}.template.json`, 'utf8'));
const tf = JSON.parse(fs.readFileSync(`out/${name}/terraform/stacks/${stackId}/cdk.tf.json`, 'utf8'));
const log = fs.readFileSync(`out/${name}.log`, 'utf8');
const report = JSON.parse(log.slice(log.indexOf('{'))).report;
const { bridgeDataDir, readBridgeDataIndex } = require('./lib/awscc');
const idx = readBridgeDataIndex();
const mod = m => JSON.parse(fs.readFileSync(require('path').join(bridgeDataDir(), idx.modules[m]), 'utf8'));

const byType = {};
const missing = [];
let literalChecks = 0;
for (const [lid, r] of Object.entries(cfn.Resources)) {
  const m = report.mapping[lid];
  const row = byType[r.Type] ??= { cfn: 0, tf: {} };
  row.cfn++;
  if (!m) { missing.push(`${lid} (${r.Type}) has no Terraform counterpart`); continue; }
  for (const a of m.tf) { const ty = a.split('.')[0]; row.tf[ty] = (row.tf[ty] || 0) + 1; }
  // every top-level CFN property must appear under its tf key in the TF body
  const t = idx.types[r.Type];
  for (const addr of m.tf) {
    const [ty, id] = addr.split('.');
    const body = tf.resource[ty][id];
    const props = t.state === 'generated' ? mod(t.module).resources[r.Type].properties : null;
    for (const k of Object.keys(r.Properties || {})) {
      const tk = props ? props[k] : mod(t.module).overrides[r.Type].copiedPropertyKeys[k];
      if (t.state !== 'generated' && ['Roles', 'Users', 'Groups'].includes(k)) { continue; } // → for_each
      if (!tk || body[tk] === undefined) { missing.push(`${lid}.${k} → ${tk ?? '?'} absent in ${addr}`); continue; }
      // literal scalar / scalar-list values must be equal (JSON-typed: a "true" string for a bool counts as a diff)
      const v = r.Properties[k];
      const scalar = x => x === null || ['string', 'number', 'boolean'].includes(typeof x);
      if ((scalar(v) || (Array.isArray(v) && v.every(scalar))) && !JSON.stringify(v).includes('Fn::') && !JSON.stringify(body[tk]).includes('${')) {
        literalChecks++;
        if (JSON.stringify(v) !== JSON.stringify(body[tk])) { missing.push(`${lid}.${k}: CFN ${JSON.stringify(v)} != TF ${JSON.stringify(body[tk])}`); }
      }
    }
  }
}
const tfTotals = {};
for (const [ty, rs] of Object.entries(tf.resource)) { tfTotals[ty] = Object.keys(rs).length; }
const extra = Object.keys(report.mapping).filter(l => !cfn.Resources[l]);
console.log(JSON.stringify({
  cfnResourceCount: Object.keys(cfn.Resources).length,
  tfResourceCount: Object.values(tfTotals).reduce((a, b) => a + b, 0),
  tfData: Object.fromEntries(Object.entries(tf.data || {}).map(([k, v]) => [k, Object.keys(v).length])),
  byType, tfTotals,
  cfnOnlySections: Object.keys(cfn).filter(k => !['Resources', 'Outputs'].includes(k)).map(k => `${k}: ${Object.keys(cfn[k]).join(',')}`),
  cfnOutputs: Object.keys(cfn.Outputs || {}), tfOutputs: Object.keys(tf.output || {}),
  literalChecks, propertiesWithoutCounterpart: missing,mappedButNotInCfnTemplate: extra,
  losses: report.losses,
}, null, 1));
