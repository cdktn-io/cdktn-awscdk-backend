// A run fails only on new failures and on known gaps that now pass: node --test emulator/test/known-gaps.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { load, classify, verdict, validate } = require('../lib/known-gaps');

const gap = { test: 'corpus:a', flavour: 'stock', category: 'refused-property', detail: 'X', match: 'X is a property', upstream: null };
const fail = (t, e) => ({ test: t, tool: 'terraform', result: 'fail', firstError: e });
const pass = t => ({ test: t, tool: 'terraform', result: 'pass', firstError: null });

test('a failure with the listed cause is a known gap', () => {
  assert.equal(classify(fail('corpus:a', 'initial apply: X is a property of T'), [gap]).label, 'known-gap');
});

test('a listed app failing on a different cause is a new failure', () => {
  assert.equal(classify(fail('corpus:a', 'initial apply: Y broke'), [gap]).label, 'new-failure');
});

test('an unlisted failure is a new failure', () => {
  assert.equal(classify(fail('corpus:b', 'X is a property'), [gap]).label, 'new-failure');
});

test('a listed app that now passes is a stale gap', () => {
  assert.equal(classify(pass('corpus:a'), [gap]).label, 'stale-gap');
});

test('the verdict fails on new failures and stale gaps, and passes on known gaps alone', () => {
  assert.equal(verdict([pass('corpus:b'), fail('corpus:a', 'X is a property')], [gap]).ok, true);
  assert.equal(verdict([fail('corpus:a', 'X is a property'), fail('corpus:c', 'boom')], [gap]).ok, false);
  const stale = verdict([pass('corpus:a')], [gap]);
  assert.equal(stale.ok, false);
  assert.deepEqual(stale.counts, { pass: 0, knownGap: 0, newFailure: 0, staleGap: 1 });
});

test('entries are validated and filtered by flavour', () => {
  assert.throws(() => validate([{ ...gap, category: 'nope' }]), /category/);
  assert.throws(() => validate([gap, gap]), /twice/);
  assert.throws(() => validate([{ ...gap, match: '' }]), /match/);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gaps-')), 'g.json');
  fs.writeFileSync(f, JSON.stringify({ gaps: [gap, { ...gap, flavour: 'cdktn' }] }));
  assert.equal(load('cdktn', f).length, 1);
});

test('the shipped known-gaps.json is valid', () => {
  for (const flavour of ['stock', 'cdktn']) assert.ok(Array.isArray(load(flavour)));
});
