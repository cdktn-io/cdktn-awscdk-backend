/**
 * Needs the fork builds from local-packages (a full synth), so CI's stock-dependency job does not run this folder.
 * required_providers.awscc as synthesized: @cdktn/awscc's exact pin by default, the awsccVersion option when set. */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { CdktnSynthesisBackend } from '../../src';
import { readBridgeDataIndex } from '../../src/awscc';

function requiredProviders(options: { awsccVersion?: string }): any {
  const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-provider-version-'));
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1', ...options }) });
  new sqs.Queue(new cdk.Stack(app, 'P'), 'Q');
  app.synth();
  const tf = JSON.parse(fs.readFileSync(path.join(outdir, 'terraform', 'stacks', 'P', 'cdk.tf.json'), 'utf8'));
  fs.rmSync(outdir, { recursive: true, force: true });
  return tf.terraform.required_providers;
}

test('without awsccVersion, awscc is pinned to the version @cdktn/awscc was generated from', () => {
  const awscc = requiredProviders({}).awscc;
  assert.deepEqual(awscc, { source: 'cdktn-io/awscc', version: readBridgeDataIndex().awsccProviderVersion });
});

test('awsccVersion replaces the awscc version and leaves cfncompat alone', () => {
  const rp = requiredProviders({ awsccVersion: '>= 1.112.1, < 2.0.0' });
  assert.deepEqual(rp.awscc, { source: 'cdktn-io/awscc', version: '>= 1.112.1, < 2.0.0' });
  assert.equal(rp.cfncompat.version, '0.4.0');
});
