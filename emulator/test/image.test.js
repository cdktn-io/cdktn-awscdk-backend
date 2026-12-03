// The cdktn patch image's real-types overlay applies only to that image: node --test emulator/test/image.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

/** run the guard on one state in a child process with T1_EMULATOR set, so the overlay decision is the real one */
function guard(flavour, types, extraEnv = {}) {
  const code = `const { checkState } = require(${JSON.stringify(path.join(__dirname, '..', 'lib', 'guard'))});
    const resources = ${JSON.stringify(types)}.map(t => ({ address: t + '.X', mode: 'managed', type: t }));
    process.stdout.write(JSON.stringify(checkState({ values: { root_module: { resources } } })));`;
  const env = { ...process.env, ...extraEnv };
  delete env.EMULATOR_IMAGE;
  if (flavour) env.T1_EMULATOR = flavour; else delete env.T1_EMULATOR;
  Object.assign(env, extraEnv);
  return JSON.parse(execFileSync(process.execPath, ['-e', code], { env, encoding: 'utf8' }));
}

test('the stock pin keeps IAM roles and VPCs as blobs', () => {
  const g = guard(undefined, ['awscc_iam_role', 'awscc_ec2_vpc', 'awscc_sqs_queue']);
  assert.deepEqual(g.violations.map(v => v.type), ['awscc_iam_role', 'awscc_ec2_vpc']);
});

test('the cdktn image makes the patched types real and still fails every other blob type', () => {
  const g = guard('cdktn', ['awscc_iam_role', 'awscc_ec2_vpc', 'awscc_lambda_permission', 'awscc_logs_query_definition']);
  assert.deepEqual(g.real.map(r => r.cfnType), ['AWS::IAM::Role', 'AWS::EC2::VPC', 'AWS::Lambda::Permission']);
  assert.deepEqual(g.violations.map(v => v.type), ['awscc_logs_query_definition']);
});

test('an EMULATOR_IMAGE that disagrees with T1_EMULATOR is refused rather than guessed at', () => {
  assert.throws(() => guard('stock', ['awscc_sqs_queue'], { EMULATOR_IMAGE: 'aws-emulator-cdktn:1.0.1029-cdktn.1' }), /disagrees/);
});
