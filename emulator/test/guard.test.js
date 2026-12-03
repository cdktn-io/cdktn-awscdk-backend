// Behaviour of the honesty guard on `show -json` state documents (no emulator needed): node --test emulator/test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkState } = require('../lib/guard');

const state = (resources, child_modules = []) => ({ values: { root_module: { resources, child_modules } } });
const r = (address, mode = 'managed') => ({ address, mode, type: address.replace(/^data\./, '').split('.')[0] });

test('a state of real emulated types passes', () => {
  const g = checkState(state([r('awscc_sqs_queue.Q'), r('awscc_lambda_function.F'), r('awscc_dynamodb_table.T')]));
  assert.equal(g.ok, true);
  assert.deepEqual(g.real.map(x => x.cfnType), ['AWS::SQS::Queue', 'AWS::Lambda::Function', 'AWS::DynamoDB::Table']);
});

test('a blob type fails the run and names the resource', () => {
  const g = checkState(state([r('awscc_sqs_queue.Q'), r('awscc_iam_role.R')]));
  assert.equal(g.ok, false);
  assert.deepEqual(g.violations.map(v => v.address), ['awscc_iam_role.R']);
});

test('a blob type declared as a fake is accepted, and only that one', () => {
  const fakes = [{ address: 'awscc_iam_role.R', reason: 'pre-created through IAM' }];
  const g = checkState(state([r('awscc_iam_role.R'), r('awscc_iam_role.Other')]), fakes);
  assert.equal(g.ok, false);
  assert.deepEqual(g.faked.map(x => x.address), ['awscc_iam_role.R']);
  assert.deepEqual(g.violations.map(v => v.address), ['awscc_iam_role.Other']);
});

test('a type-wide fake covers every instance, including for_each keys', () => {
  const g = checkState(state([r('awscc_iam_role_policy.P["a"]'), r('awscc_iam_role_policy.P["b"]')]), [{ address: 'awscc_iam_role_policy.*', reason: 'admin policy stands in' }]);
  assert.equal(g.ok, true);
  assert.equal(g.faked.length, 2);
});

test('an exact fake address also covers that resource\'s instances', () => {
  const g = checkState(state([r('awscc_ec2_vpc.V[0]')]), [{ address: 'awscc_ec2_vpc.V', reason: 'x' }]);
  assert.equal(g.ok, true);
});

test('a fake without a reason is refused', () => {
  assert.throws(() => checkState(state([]), [{ address: 'awscc_iam_role.R' }]), /reason/);
});

test('declared fakes that match nothing are reported', () => {
  const g = checkState(state([r('awscc_sqs_queue.Q')]), [{ address: 'awscc_iam_role.*', reason: 'x' }]);
  assert.deepEqual(g.unusedFakes, ['awscc_iam_role.*']);
});

test('listed non-Cloud-Control types pass: custom resources, terraform_data, cfncompat data sources, remote state', () => {
  const g = checkState(state([
    r('cfncompat_custom_resource.C'), r('terraform_data.D'),
    r('data.cfncompat_pseudo_parameters.pseudo', 'data'), r('data.terraform_remote_state.Producer', 'data'),
  ]));
  assert.equal(g.ok, true);
  assert.equal(g.local.length, 4);
});

test('an unclassified provider type fails (nothing is real by default)', () => {
  const g = checkState(state([r('aws_s3_bucket.B'), r('data.cfncompat_unknown_thing.X', 'data')]));
  assert.deepEqual(g.violations.map(v => v.address), ['aws_s3_bucket.B', 'data.cfncompat_unknown_thing.X']);
});

test('an awscc data source of a blob type fails like the resource would', () => {
  const g = checkState(state([r('data.awscc_iam_role.R', 'data')]));
  assert.equal(g.ok, false);
});

test('resources in child modules are checked', () => {
  const g = checkState(state([], [{ resources: [{ address: 'module.m.awscc_kms_key.K', mode: 'managed', type: 'awscc_kms_key' }] }]));
  assert.deepEqual(g.violations.map(v => v.address), ['module.m.awscc_kms_key.K']);
});

test('an empty state passes (outputs-only stacks)', () => {
  assert.equal(checkState(state([])).ok, true);
  assert.equal(checkState({ values: null }).ok, true);
});
