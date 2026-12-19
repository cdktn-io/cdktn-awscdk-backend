'use strict';
// destroy() with a stand-in terraform that records its calls: when it may skip init, and when it must plan
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { TerraformEngine } = require('../lib/engine');

const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, args.join(' ') + '\\n');
if (args[0] === 'version') { console.log('Terraform v1.17.0'); }
if (args[0] === 'show') { process.stdout.write(fs.readFileSync(process.env.FAKE_SHOW)); }
`;

const roots = [];
test.after(() => roots.forEach(r => fs.rmSync(r, { recursive: true, force: true })));

/** a synthesized stack with the given backend, never deployed from this machine (no workspace) */
function neverDeployed(backend) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-engine-destroy-'));
  roots.push(root);
  const entryPath = path.join(root, 'cdk.out', 'terraform', 'stacks', 'S');
  fs.mkdirSync(entryPath, { recursive: true });
  fs.writeFileSync(path.join(entryPath, 'cdk.tf.json'), JSON.stringify({ terraform: { backend } }));
  const bin = path.join(root, 'fake-terraform');
  fs.writeFileSync(bin, FAKE, { mode: 0o755 });
  const log = path.join(root, 'calls.log');
  const ctx = {
    workspaceDirectory: path.join(root, '.cdk-engine', 'terraform', '111111111111', 'us-east-1', 'S'),
    projectDirectory: root,
    engineConfig: { binary: bin, env: { FAKE_LOG: log, FAKE_SHOW: path.join(__dirname, 'fixtures', 'delete.plan.json') } },
    progress: async () => {},
  };
  const stack = { displayName: 'S', entry: 'terraform/stacks/S', entryPath, engineProperties: {} };
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(l => l.split(' ')[0]) : []);
  return { ctx, stack, calls };
}

test('destroy: a remote backend is planned and destroyed even when this machine has no workspace for the stack', async () => {
  const f = neverDeployed({ s3: { bucket: 'b', key: 'k/S.tfstate', region: 'us-east-1' } });
  const r = await new TerraformEngine().destroy(f.stack, f.ctx);
  assert.deepEqual(r, { type: 'success' });
  assert.deepEqual(f.calls(), ['version', 'init', 'plan', 'show', 'apply']);
});

test('destroy: a local backend with no workspace and no state file existed nowhere; nothing runs', async () => {
  const f = neverDeployed({ local: { path: 'terraform.tfstate' } });
  const r = await new TerraformEngine().destroy(f.stack, f.ctx);
  assert.deepEqual(r, { type: 'success', existed: false });
  assert.deepEqual(f.calls(), []);
  assert.ok(!fs.existsSync(f.ctx.workspaceDirectory));
});

test('destroy: a local backend whose state file lies outside the missing workspace is planned and destroyed', async () => {
  const state = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-engine-state-')), 'S.tfstate');
  roots.push(path.dirname(state));
  fs.writeFileSync(state, JSON.stringify({ version: 4, resources: [{ mode: 'managed', type: 'awscc_sqs_queue', name: 'Q', instances: [{}] }] }));
  const f = neverDeployed({ local: { path: state } });
  const r = await new TerraformEngine().destroy(f.stack, f.ctx);
  assert.deepEqual(r, { type: 'success' });
  assert.deepEqual(f.calls(), ['version', 'init', 'plan', 'show', 'apply']);
});
