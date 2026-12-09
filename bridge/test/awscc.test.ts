/** The awscc resolver (src/awscc.ts): directory overrides, the format check, and the default package resolution. */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BRIDGE_DATA_ENV, GENERATED_ENV, bridgeDataDir, loadAwsccModule, loadFromCfn, readBridgeDataIndex } from '../src/awscc';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'awscc-resolver-'));
function withEnv<T>(name: string, value: string, fn: () => T): T {
  const old = process.env[name];
  process.env[name] = value;
  try { return fn(); } finally { if (old === undefined) { delete process.env[name]; } else { process.env[name] = old; } }
}
let awsccInstalled = true;
try { require.resolve('@cdktn/awscc/bridge-data'); } catch { awsccInstalled = false; }

test('CDKTN_AWSCC_BRIDGE_DATA names the bridge data directory', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ formatVersion: 1, awsccProviderVersion: '9.9.9', modules: {}, types: {} }));
  withEnv(BRIDGE_DATA_ENV, dir, () => {
    assert.equal(bridgeDataDir(), dir);
    assert.equal(readBridgeDataIndex().awsccProviderVersion, '9.9.9');
  });
});

test('a bridge data format other than 1 is refused', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ formatVersion: 2 }));
  assert.throws(() => readBridgeDataIndex(dir), /has format 2, this backend reads format 1/);
});

test('CDKTN_AWSCC_GENERATED loads the runtime and the modules from one directory', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, '_from-cfn.js'), 'exports.marker = "runtime";');
  fs.mkdirSync(path.join(dir, 'aws-test'));
  fs.writeFileSync(path.join(dir, 'aws-test', 'index.js'), 'exports.CcThing = class CcThing {};');
  withEnv(GENERATED_ENV, dir, () => {
    assert.equal((loadFromCfn() as any).marker, 'runtime');
    assert.equal(loadAwsccModule('aws-test').CcThing.name, 'CcThing');
  });
});

test('by default the bridge data is the @cdktn/awscc subpath, or the error names the override', () => {
  if (awsccInstalled) {
    const dir = bridgeDataDir();
    assert.match(dir, /node_modules[\\/]@cdktn[\\/]awscc[\\/]bridge-data$/);
    assert.equal(readBridgeDataIndex(dir).types['AWS::S3::Bucket'].module, 'aws-s3');
    assert.equal(typeof loadAwsccModule('aws-s3').CcBucket, 'function');
    assert.equal(typeof loadFromCfn().hydrateFromCfn, 'function');
  } else {
    assert.throws(() => bridgeDataDir(), /cannot resolve @cdktn\/awscc\/bridge-data .*CDKTN_AWSCC_BRIDGE_DATA/);
    assert.throws(() => loadFromCfn(), /cannot resolve @cdktn\/awscc\/bridge .*CDKTN_AWSCC_GENERATED/);
  }
});
