#!/usr/bin/env node
/**
 * Local end-to-end proof of the cross-stack wiring, without AWS: node e2e-remote-state.js <probe case dir> <workdir>
 * Takes the Producer and Consumer cdk.tf.json the bridge emitted for a probe case and writes a plain pair of Terraform
 * configs into <workdir>/stacks/{Producer,Consumer}, the same layout as cdk.out/terraform/stacks:
 *   - kept verbatim: `terraform.backend`, every `output` name, every `data.terraform_remote_state` block;
 *   - every awscc_* resource becomes a terraform_data of the same name (no credentials needed): in the producer its
 *     `input` is a literal (VALUE env, default "bucket-v1"), in the consumer its `input` is the bridge's expression;
 *   - references `awscc_<type>.<name>.<attr>` in producer outputs become `terraform_data.<name>.output` (an ARN-shaped
 *     attribute is prefixed with "arn:aws:s3:::" so the two outputs differ);
 *   - providers and required_providers are dropped (terraform_data and terraform_remote_state are built in).
 * e2e-remote-state.sh applies the producer, then the consumer, with the local backend.
 */
const fs = require('fs');
const path = require('path');
const [caseDir, work] = process.argv.slice(2);
const read = s => JSON.parse(fs.readFileSync(path.join(caseDir, 'terraform', 'stacks', s, 'cdk.tf.json'), 'utf8'));
const value = process.env.VALUE || 'bucket-v1';

function plain(tf, producer) {
  const out = { terraform: { backend: tf.terraform.backend } };
  const res = {};
  for (const [type, rs] of Object.entries(tf.resource || {})) {
    if (!type.startsWith('awscc_')) continue;
    for (const [name, r] of Object.entries(rs)) {
      const exprs = Object.entries(r).filter(([k, v]) => k !== '//' && typeof v === 'string' && v.includes('${'));
      res[name] = { input: producer ? value : Object.fromEntries(exprs) };
    }
  }
  if (Object.keys(res).length) out.resource = { terraform_data: res };
  if (tf.data && tf.data.terraform_remote_state) out.data = { terraform_remote_state: tf.data.terraform_remote_state };
  const outputs = {};
  for (const [k, o] of Object.entries(tf.output || {})) {
    outputs[k] = { ...o, value: String(o.value).replace(/\$\{awscc_[a-z0-9_]+\.([A-Za-z0-9_]+)\.([a-z_]+)\}/g, (_, n, a) => (a === 'arn' ? `arn:aws:s3:::\${terraform_data.${n}.output}` : `\${terraform_data.${n}.output}`)) };
  }
  if (!producer) {
    for (const name of Object.keys(res)) outputs[`read_${name}`] = { value: `\${terraform_data.${name}.output}` };
  }
  if (Object.keys(outputs).length) out.output = outputs;
  return out;
}

for (const [s, producer] of [['Producer', true], ['Consumer', false]]) {
  const d = path.join(work, 'stacks', s);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'main.tf.json'), JSON.stringify(plain(read(s), producer), null, 2));
}
