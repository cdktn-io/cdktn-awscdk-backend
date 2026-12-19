'use strict';
// Version checks and workspace handling, without running terraform
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { satisfies, checkVersion, binaryName, forgetArgs } = require('../lib/binary');
const { prepareWorkspace, recordBackend } = require('../lib/workspace');

test('version constraints', () => {
  assert.ok(satisfies('1.17.0', '>= 1.8.0'));
  assert.ok(!satisfies('1.7.5', '>= 1.8.0'));
  assert.ok(satisfies('1.13.2', '>= 1.8.0, < 2.0.0'));
  assert.ok(satisfies('1.13.2', '~> 1.8'));
  assert.ok(!satisfies('2.0.0', '~> 1.8'));
  assert.ok(satisfies('1.8.9', '~> 1.8.1'));
  assert.ok(!satisfies('1.9.0', '~> 1.8.1'));
  assert.ok(satisfies('1.10.0-beta1', '>= 1.10.0'));
});

test('the version check uses the constraint of the detected flavor', () => {
  const required = { terraform: '>= 1.8.0', opentofu: '>= 1.9.0' };
  assert.doesNotThrow(() => checkVersion({ bin: 'terraform', flavor: 'terraform', version: '1.8.0' }, required));
  assert.throws(() => checkVersion({ bin: 'tofu', flavor: 'opentofu', version: '1.8.0' }, required), /requires opentofu >= 1\.9\.0/);
  assert.doesNotThrow(() => checkVersion({ bin: 'tofu', flavor: 'opentofu', version: '1.0.0' }, undefined));
});

test('-suppress-forget-errors only for OpenTofu 1.12.0 and later', () => {
  assert.deepEqual(forgetArgs({ bin: 'tofu', flavor: 'opentofu', version: '1.13.2' }), ['-suppress-forget-errors']);
  assert.deepEqual(forgetArgs({ bin: 'tofu', flavor: 'opentofu', version: '1.12.0' }), ['-suppress-forget-errors']);
  assert.deepEqual(forgetArgs({ bin: 'tofu', flavor: 'opentofu', version: '1.11.6' }), []);
  assert.deepEqual(forgetArgs({ bin: 'terraform', flavor: 'terraform', version: '1.17.0' }), []);
});

test('binary: engine config, then TERRAFORM_BINARY_NAME, then terraform', () => {
  assert.equal(binaryName({ binary: '/opt/tofu' }, { TERRAFORM_BINARY_NAME: 'x' }), '/opt/tofu');
  assert.equal(binaryName({}, { TERRAFORM_BINARY_NAME: 'tofu' }), 'tofu');
  assert.equal(binaryName({}, {}), 'terraform');
});

const roots = [];
test.after(() => roots.forEach(r => fs.rmSync(r, { recursive: true, force: true })));

function fixtureStack(backend) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cdk-engine-'));
  roots.push(root);
  const entryPath = path.join(root, 'cdk.out', 'terraform', 'stacks', 'S');
  fs.mkdirSync(entryPath, { recursive: true });
  const write = (b) => fs.writeFileSync(path.join(entryPath, 'cdk.tf.json'), JSON.stringify({
    terraform: { backend: b },
    provider: { awscc: [{ region: 'us-east-1' }, { region: 'eu-west-1', alias: 'eu' }], cfncompat: [{ region: 'us-east-1' }] },
  }));
  write(backend);
  const stack = { displayName: 'S', entry: 'terraform/stacks/S', entryPath };
  const ctx = { workspaceDirectory: path.join(root, '.cdk-engine', 'terraform', '111111111111', 'us-east-1', 'S'), engineConfig: {} };
  return { root, entryPath, stack, ctx, write };
}

test('workspace: entry copied outside the assembly, local state anchored in the workspace', () => {
  const f = fixtureStack({ local: { path: 'terraform.tfstate' } });
  const ws = prepareWorkspace(f.stack, f.ctx);
  assert.equal(ws.dir, f.ctx.workspaceDirectory);
  assert.ok(fs.existsSync(path.join(ws.dir, 'cdk.tf.json')));
  assert.equal(ws.stateFile, path.join(ws.dir, 'terraform.tfstate'));
  assert.ok(!ws.stateFile.includes(`${path.sep}cdk.out${path.sep}`));
});

test('workspace: files the stack no longer synthesizes are removed, engine files kept', () => {
  const f = fixtureStack({ local: {} });
  fs.writeFileSync(path.join(f.entryPath, 'extra.tf.json'), '{}');
  const ws = prepareWorkspace(f.stack, f.ctx);
  fs.writeFileSync(path.join(ws.dir, 'terraform.tfstate'), '{}');
  fs.rmSync(path.join(f.entryPath, 'extra.tf.json'));
  prepareWorkspace(f.stack, f.ctx);
  assert.ok(!fs.existsSync(path.join(ws.dir, 'extra.tf.json')));
  assert.ok(fs.existsSync(path.join(ws.dir, 'terraform.tfstate')));
});

test('workspace: provider overrides per configuration, aliases kept', () => {
  const f = fixtureStack({ local: {} });
  f.ctx.engineConfig = { providerOverrides: { awscc: { endpoints: { cloudcontrolapi: 'https://127.0.0.1:1' } } } };
  const ws = prepareWorkspace(f.stack, f.ctx);
  const o = JSON.parse(fs.readFileSync(path.join(ws.dir, 'cdk_engine_override.tf.json'), 'utf8'));
  assert.deepEqual(o, { provider: { awscc: [
    { endpoints: { cloudcontrolapi: 'https://127.0.0.1:1' } },
    { alias: 'eu', endpoints: { cloudcontrolapi: 'https://127.0.0.1:1' } },
  ] } });
});

test('workspace: changed backend coordinates are refused, never migrated', () => {
  const f = fixtureStack({ s3: { bucket: 'a', key: 'S.tfstate', region: 'us-east-1' } });
  recordBackend(prepareWorkspace(f.stack, f.ctx));
  // same coordinates, keys in another order: accepted
  f.write({ s3: { region: 'us-east-1', key: 'S.tfstate', bucket: 'a' } });
  assert.doesNotThrow(() => prepareWorkspace(f.stack, f.ctx));
  f.write({ s3: { bucket: 'b', key: 'S.tfstate', region: 'us-east-1' } });
  assert.throws(() => prepareWorkspace(f.stack, f.ctx), /backend changed .*does not move state/s);
});

test('workspace: an engine-owned file in the synthesized directory is refused', () => {
  const f = fixtureStack({ local: {} });
  fs.writeFileSync(path.join(f.entryPath, 'terraform.tfstate'), '{}');
  assert.throws(() => prepareWorkspace(f.stack, f.ctx), /engine-owned files: terraform\.tfstate/);
});
