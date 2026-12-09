// Usage: node compare3.js <name> <stackId> — compare.js for out3/: CFN template vs cdk.tf.json, plus custom resources
// (props → cfncompat_custom_resource; non-ServiceToken/ServiceTimeout props compared inside resource_properties,
// with CloudFormation's scalar-to-string delivery) and the asset manifests of both backends.
const fs = require('fs');
const [name, stackId] = process.argv.slice(2);
const OUT = 'out3';
const cfn = JSON.parse(fs.readFileSync(`${OUT}/${name}-cfn/${stackId}.template.json`, 'utf8'));
const tf = JSON.parse(fs.readFileSync(`${OUT}/${name}/terraform/stacks/${stackId}/cdk.tf.json`, 'utf8'));
const log = fs.readFileSync(`${OUT}/${name}.log`, 'utf8');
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
  if (r.Type === 'AWS::CloudFormation::CustomResource' || r.Type.startsWith('Custom::')) {
    const body = tf.resource.cfncompat_custom_resource[m.tf[0].split('.')[1]];
    const strOf = x => (x === null || typeof x !== 'object') ? String(x) : Array.isArray(x) ? x.map(strOf) : Object.fromEntries(Object.entries(x).map(([a, b]) => [a, strOf(b)]));
    for (const [k, v] of Object.entries(r.Properties || {})) {
      if (k === 'ServiceToken') { if (!body.service_token) missing.push(`${lid}.ServiceToken absent`); continue; }
      if (k === 'ServiceTimeout') { literalChecks++; if (Number(v) !== body.service_timeout) missing.push(`${lid}.ServiceTimeout ${v} != ${body.service_timeout}`); continue; }
      const tv = body.resource_properties?.[k];
      if (tv === undefined) { missing.push(`${lid}.${k} absent in resource_properties`); continue; }
      if (!JSON.stringify(v).includes('Fn::') && !JSON.stringify(v).includes('Ref') && !JSON.stringify(tv).includes('${')) {
        literalChecks++;
        if (JSON.stringify(strOf(v)) !== JSON.stringify(tv)) missing.push(`${lid}.${k}: CFN ${JSON.stringify(v)} (delivered ${JSON.stringify(strOf(v))}) != TF ${JSON.stringify(tv)}`);
      }
    }
    if (body.resource_type !== r.Type) missing.push(`${lid}: resource_type ${body.resource_type}`);
    continue;
  }
  for (const addr of m.tf) {
    const [ty, id] = addr.split('.');
    const body = tf.resource[ty][id];
    const props = t.state === 'generated' ? mod(t.module).resources[r.Type].properties : null;
    for (const k of Object.keys(r.Properties || {})) {
      const tk = props ? props[k] : mod(t.module).overrides[r.Type].copiedPropertyKeys[k];
      if (t.state !== 'generated' && mod(t.module).overrides[r.Type].targets.some(x => x.property === k)) { continue; } // → for_each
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
  losses: report.losses, warnings: report.warnings,
  assets: (() => {
    const read = f => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { files: {} };
    const a = read(`${OUT}/${name}-cfn/${stackId}.assets.json`), b = read(`${OUT}/${name}/${stackId}.assets.json`);
    const keyOf = m => Object.fromEntries(Object.entries(m.files).map(([h, f]) => [h, Object.values(f.destinations).map(d => d.objectKey).join(',')]));
    return { cfnManifest: keyOf(a), bridgeManifest: keyOf(b) };
  })(),
}, null, 1));
