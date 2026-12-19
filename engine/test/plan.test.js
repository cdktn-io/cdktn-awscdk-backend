'use strict';
// Plan interpretation on plan JSON recorded from real terraform 1.17.0 runs (record-plans.sh)
const test = require('node:test');
const assert = require('node:assert/strict');
const { interpretPlan, outputsFromJson, SENSITIVE } = require('../lib/plan');

const fixture = (name) => require(`./fixtures/${name}.plan.json`);

test('no-op: nothing to approve, nothing destructive', () => {
  const r = interpretPlan(fixture('noop'));
  assert.equal(r.noOp, true);
  assert.deepEqual(r.destructiveChanges, []);
  assert.equal(r.permissionChange, 'none');
  assert.match(r.text, /^No changes\.$/m);
});

test('create-only: not destructive, no permission change', () => {
  const r = interpretPlan(fixture('create'));
  assert.equal(r.noOp, false);
  assert.deepEqual(r.destructiveChanges, []);
  assert.equal(r.permissionChange, 'none');
  assert.deepEqual(r.summary, { add: 4, change: 0, destroy: 0, forget: 0 });
  assert.match(r.text, /\+ terraform_data\.a \(create\)/);
  assert.match(r.text, /Plan: 4 to add, 0 to change, 0 to destroy\./);
});

test('delete is destructive', () => {
  const r = interpretPlan(fixture('delete'));
  assert.deepEqual(r.destructiveChanges, [{ address: 'terraform_data.d', action: 'delete', resourceType: 'terraform_data' }]);
  assert.deepEqual(r.summary, { add: 0, change: 0, destroy: 1, forget: 0 });
});

test('replace is destructive and names the attribute forcing it', () => {
  const r = interpretPlan(fixture('replace'));
  assert.deepEqual(r.destructiveChanges, [{ address: 'terraform_data.c', action: 'replace', resourceType: 'terraform_data' }]);
  assert.deepEqual(r.summary, { add: 1, change: 0, destroy: 1, forget: 0 });
  assert.match(r.text, /-\/\+ terraform_data\.c \(replace; forces replacement: triggers_replace\)/);
});

for (const tool of ['', '.tofu']) {
  test(`forget on destroy (lifecycle destroy = false)${tool}: destructive as a forget, counted apart from deletes`, () => {
    const r = interpretPlan(fixture(`forget-destroy${tool}`));
    assert.deepEqual(r.destructiveChanges, [
      { address: 'terraform_data.kept', action: 'forget', resourceType: 'terraform_data' },
      { address: 'terraform_data.other', action: 'delete', resourceType: 'terraform_data' },
    ]);
    assert.deepEqual(r.summary, { add: 0, change: 0, destroy: 1, forget: 1 });
    assert.match(r.text, /^ {2}\. terraform_data\.kept \(forget; removed from state, the object is kept\)$/m);
    assert.match(r.text, /Plan: 0 to add, 0 to change, 1 to destroy, 1 to forget\./);
  });

  test(`replacement with lifecycle destroy = false${tool}: the old object is forgotten, the new one added`, () => {
    const r = interpretPlan(fixture(`forget-replace${tool}`));
    assert.deepEqual(r.destructiveChanges, [{ address: 'terraform_data.kept', action: 'forget', resourceType: 'terraform_data' }]);
    assert.deepEqual(r.summary, { add: 1, change: 0, destroy: 0, forget: 1 });
    assert.match(r.text, /\.\/\+ terraform_data\.kept \(replace; the old object is forgotten, not destroyed; forces replacement: triggers_replace\)/);
    assert.equal(r.permissionChange, 'none');
  });
}

test('update: changed attributes shown, sensitive values redacted everywhere', () => {
  const plan = fixture('update');
  // the recorded plan carries the secrets in clear text: the rendering must not
  assert.match(JSON.stringify(plan), /s3cret-1/);
  assert.match(JSON.stringify(plan), /s3cret-2/);
  const r = interpretPlan(plan);
  assert.deepEqual(r.destructiveChanges, []);
  assert.match(r.text, /input: "one" => "two"/);
  assert.match(r.text, /input: \(sensitive value\) => \(sensitive value\)/);
  assert.match(r.text, /~ secret = \(sensitive value\)/);
  assert.doesNotMatch(r.text, /s3cret/);
});

test('no fixture rendering leaks a sensitive value', () => {
  for (const name of ['create', 'noop', 'update', 'replace', 'delete', 'attribute-policy', 'iam-create', 'iam-delete', 'vpc-create', 'forget-destroy', 'forget-replace.tofu']) {
    assert.doesNotMatch(interpretPlan(fixture(name)).text, /s3cret/, name);
  }
});

test('IAM role creation is broadening', () => {
  const r = interpretPlan(fixture('iam-create'));
  assert.equal(r.permissionChange, 'broadening');
  assert.deepEqual(r.destructiveChanges, []);
});

test('IAM role deletion alone is non-broadening and destructive', () => {
  const r = interpretPlan(fixture('iam-delete'));
  assert.equal(r.permissionChange, 'non-broadening');
  assert.deepEqual(r.destructiveChanges, [{ address: 'awscc_iam_role.r', action: 'delete', resourceType: 'awscc_iam_role' }]);
});

test('the Vpc showcase (40 awscc resources) has no permission change', () => {
  const r = interpretPlan(fixture('vpc-create'));
  assert.equal(r.permissionChange, 'none');
  assert.deepEqual(r.summary, { add: 40, change: 0, destroy: 0, forget: 0 });
});

test('a permission attribute in a non-IAM type is broadening', () => {
  assert.equal(interpretPlan(fixture('attribute-policy')).permissionChange, 'broadening');
});

test('unknown actions fail safe to broadening', () => {
  const plan = structuredClone(fixture('create'));
  plan.resource_changes[0].change.actions = ['teleport'];
  assert.equal(interpretPlan(plan).permissionChange, 'broadening');
});

test('a moved resource is a change, not a no-op', () => {
  const plan = structuredClone(fixture('noop'));
  const rc = plan.resource_changes.find((c) => c.address === 'terraform_data.a');
  rc.previous_address = 'terraform_data.old';
  const r = interpretPlan(plan);
  assert.equal(r.noOp, false);
  assert.match(r.text, /moved from terraform_data\.old/);
});

test('an errored plan or another JSON document is refused', () => {
  assert.throws(() => interpretPlan({ ...fixture('create'), errored: true }), /errored/);
  assert.throws(() => interpretPlan({ resource_changes: {} }), /saved plan/);
});

test('outputs: strings as is, other values as JSON, sensitive redacted', () => {
  assert.deepEqual(outputsFromJson({
    a: { sensitive: false, type: 'string', value: 'x' },
    b: { sensitive: false, type: ['list', 'string'], value: ['p', 'q'] },
    c: { sensitive: true, type: 'string', value: 'hunter2' },
  }), { a: 'x', b: '["p","q"]', c: SENSITIVE });
});
