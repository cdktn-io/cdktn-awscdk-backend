/**
 * The comparison the probes rely on (test/semantic), tested on its own: what it must not see, what it must see, and that
 * the recorded goldens are ones it understands. Needs none of the bridge's dependencies, so CI runs it.
 */
import { describe, test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { compareAddresses, compareMeaning, Inventories, Result } from './semantic/compare';
import { parseTemplate, render } from './semantic/hcl';
import { classify, classifyError } from './semantic/messages';
import { readTf, toRecord } from './semantic/record';

const inv = (resources: Record<string, string>, more: Partial<Inventories[string]> = {}): Inventories => ({ P: { resources, variables: [], outputs: [], ...more } });
const QUEUES = { 'awscc_sqs_queue.A1': 'P/A/Cc', 'awscc_sqs_queue.B1': 'P/B/Cc' };
const NAMES = inv(QUEUES);
const ok = (v: unknown, locals?: Record<string, unknown>): Result => ({ ok: v, ...(locals ? { locals: { P: locals } } : {}) });
const changes = (golden: unknown, now: unknown, g = NAMES, n = g) => compareMeaning(ok(golden), ok(now), g, n);
const equal = (golden: unknown, now: unknown) => assert.deepEqual(changes(golden, now), []);
const differs = (golden: unknown, now: unknown, at?: string) => {
  const d = changes(golden, now);
  assert.equal(d.length > 0, true, `no difference between ${JSON.stringify(golden)} and ${JSON.stringify(now)}`);
  if (at) { assert.equal(d[0].at, at); }
};

describe('compareMeaning does not see', () => {
  test('object key order', () => equal({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 }));
  test('the spelling of an HCL expression', () => {
    equal('${jsonencode({"b" = 1, "a" = awscc_sqs_queue.A1.arn})}', '${jsonencode({ a = (awscc_sqs_queue.A1.arn), "b" = 1 })}');
    equal('${join("", ["x-", awscc_sqs_queue.A1.arn])}', 'x-${awscc_sqs_queue.A1.arn}');
    equal('${[for p in var.x : p.arn]}', '${[for item in var.x : item.arn]}');
  });
  test('the order of a set', () => equal({ '(set)': ['a', 'b'] }, { '(set)': ['b', 'a'] }));
  test('the order of a list of resource names', () => equal(['awscc_sqs_queue.A1', 'awscc_sqs_queue.B1'], ['awscc_sqs_queue.B1', 'awscc_sqs_queue.A1']));
  test('key order of a JSON document', () => equal({ '(json)': { a: 1, b: 2 } }, { '(json)': { b: 2, a: 1 } }));
  test('// metadata', () => equal({ a: 1, '//': { metadata: 1 } }, { a: 1 }));
  test('a resource renamed everywhere it is used', () => {
    const now = inv({ 'awscc_sqs_queue.NEW': 'P/A/Cc', 'awscc_sqs_queue.B1': 'P/B/Cc' });
    assert.deepEqual(changes({ A1: { arn: '${awscc_sqs_queue.A1.arn}' } }, { NEW: { arn: '${awscc_sqs_queue.NEW.arn}' } }, NAMES, now), []);
  });
  test('a data source renamed everywhere it is used', () => {
    const reads = (name: string): Result => ({ ok: `\${data.aws_region.${name}.id}`, data: { P: { [`data.aws_region.${name}`]: 'P/r' } } });
    assert.deepEqual(compareMeaning(reads('a'), reads('b'), NAMES, NAMES), []);
  });
  test('a local renamed everywhere it is used', () => {
    assert.deepEqual(compareMeaning(ok('${local.a.x}', { a: { x: 1 } }), ok('${local.b.x}', { b: { x: 1 } }), NAMES, NAMES), []);
    // two with the same value
    assert.deepEqual(compareMeaning(ok('${local.a1.x}', { a1: { x: 1 }, a2: { x: 1 } }), ok('${local.b1.x}', { b1: { x: 1 }, b2: { x: 1 } }), NAMES, NAMES), []);
  });
});

describe('compareMeaning sees', () => {
  test('a changed value', () => differs({ a: { b: 1 } }, { a: { b: 2 } }, 'ok.a.b'));
  test('a value of another JSON type', () => { differs({ a: 1 }, { a: '1' }); differs({ a: true }, { a: 'true' }); differs({ a: null }, {}); });
  test('a missing or extra key', () => { differs({ a: 1, b: 2 }, { a: 1 }, 'ok.b'); differs({ a: 1 }, { a: 1, b: 2 }, 'ok.b'); });
  test('the order of a list', () => differs(['x', 'y'], ['y', 'x']));
  test('a member of a set, and a repeated one', () => { differs({ '(set)': ['a', 'b'] }, { '(set)': ['a', 'c'] }); differs({ '(set)': ['a'] }, { '(set)': ['a', 'a'] }); });
  test('JSON text outside a JSON attribute', () => differs('{"a":1,"b":2}', '{"b":2,"a":1}'));
  test('a reference to another resource', () => differs('${awscc_sqs_queue.A1.arn}', '${awscc_sqs_queue.B1.arn}'));
  test('a reference to another attribute', () => differs('${awscc_sqs_queue.A1.arn}', '${awscc_sqs_queue.A1.id}'));
  test('two resources that swapped names', () => {
    const now = inv({ 'awscc_sqs_queue.A1': 'P/B/Cc', 'awscc_sqs_queue.B1': 'P/A/Cc' });
    assert.notDeepEqual(compareAddresses(NAMES, now).concat(changes('${awscc_sqs_queue.A1.arn}', '${awscc_sqs_queue.B1.arn}', NAMES, now)), []);
  });
  test('a reference left on the old name of a renamed resource', () => {
    const now = inv({ 'awscc_sqs_queue.NEW': 'P/A/Cc', 'awscc_sqs_queue.B1': 'P/B/Cc' });
    assert.notDeepEqual(changes({ A1: '${awscc_sqs_queue.A1.arn}' }, { NEW: '${awscc_sqs_queue.B1.arn}' }, NAMES, now), []);
  });
  test('text that equals a name, where it is a value', () => {
    const now = inv({ 'awscc_sqs_queue.NEW': 'P/A/Cc', 'awscc_sqs_queue.B1': 'P/B/Cc' });
    assert.equal(changes({ logical_resource_id: 'A1' }, { logical_resource_id: 'NEW' }, NAMES, now).length, 1);
  });
  test('the literal text of a template', () => { differs('a-${awscc_sqs_queue.A1.arn}', 'b-${awscc_sqs_queue.A1.arn}'); differs('$${x}', '${x}'); });
  test('a missing and an extra resource', () => {
    const one = inv({ 'awscc_sqs_queue.A1': 'P/A/Cc' });
    assert.deepEqual(changes(1, 1, NAMES, one).map(d => d.at), ['P: awscc_sqs_queue.B1']);
    assert.deepEqual(changes(1, 1, one, NAMES).map(d => d.at), ['P: awscc_sqs_queue.B1']);
  });
  test('a missing data source and a missing stack', () => {
    assert.equal(compareMeaning({ ok: 1, data: { P: { 'data.aws_region.r': 'P/r' } } }, ok(1), NAMES, NAMES).length, 1);
    assert.equal(changes(1, 1, NAMES, {}).length, 1);
  });
  test('a changed local', () => assert.notDeepEqual(compareMeaning(ok(1, { a: 1 }), ok(1, { a: 2 }), NAMES, NAMES), []));
  test('a refusal instead of a synth', () => assert.notDeepEqual(compareMeaning(ok(1), { refused: 'x' }, NAMES, {}), []));
});

describe('compareAddresses sees', () => {
  test('a renamed resource, with its old and new address', () => {
    const [d, ...rest] = compareAddresses(NAMES, inv({ 'awscc_sqs_queue.NEW': 'P/A/Cc', 'awscc_sqs_queue.B1': 'P/B/Cc' }));
    assert.deepEqual([d.golden, d.now, rest.length], ['awscc_sqs_queue.A1', 'awscc_sqs_queue.NEW', 0]);
  });
  test('a renamed variable, output or stack', () => {
    assert.equal(compareAddresses(inv({}, { outputs: ['a'], variables: ['v'] }), inv({}, { outputs: ['b'], variables: ['w'] })).length, 4);
    assert.equal(compareAddresses(inv({}), { Q: inv({}).P }).length, 2);
  });
  test('not the order of resources', () => assert.deepEqual(compareAddresses(NAMES, inv(Object.fromEntries(Object.entries(QUEUES).reverse()))), []));
});

describe('messages', () => {
  const NOT_BOOLEAN = '[cdktn-bridge] P/Asg/ASG (Asg1): UpdatePolicy.X.WillReplace is "yes": not a CloudFormation boolean (true or false)';
  const refusals = (a: string, b: string) => compareMeaning({ refused: classifyError(a) }, { refused: classifyError(b) });
  test('are compared by category and names, not wording', () => {
    assert.deepEqual(classify(NOT_BOOLEAN), { '(message)': 'policy-not-boolean', at: 'P/Asg/ASG', lid: 'Asg1', policy: 'UpdatePolicy.X.WillReplace', value: '"yes"' });
    assert.deepEqual(refusals(NOT_BOOLEAN, NOT_BOOLEAN.replace('(true or false)', '(write true or false)')), []);
  });
  test('differ by construct path, property, or category', () => {
    assert.equal(refusals(NOT_BOOLEAN, NOT_BOOLEAN.replace('P/Asg/ASG', 'P/Other/ASG'))[0].at, 'refused.at');
    assert.equal(refusals(NOT_BOOLEAN, NOT_BOOLEAN.replace('WillReplace', 'Other'))[0].at, 'refused.policy');
    assert.notDeepEqual(refusals(NOT_BOOLEAN, '[cdktn-bridge] P/Asg/ASG (Asg1): UpdatePolicy has both AutoScalingRollingUpdate and AutoScalingInstanceRefresh'), []);
  });
  test('of an unknown kind are compared as text', () => assert.equal(classify('[cdktn-bridge] something new'), '[cdktn-bridge] something new'));
  test('lost or repeated ones differ', () => {
    const loss = classify('Q DeletionPolicy=Retain mapped to lifecycle.destroy = false');
    differs({ losses: [loss, loss] }, { losses: [loss] });
  });
});

test('readTf marks sets and JSON documents by schema, and orders blocks by construct', t0 => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'semantic-'));
  t0.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir, 'cdk.tf.json');
  const block = (at: string, more = {}) => ({ '//': { metadata: { path: at } }, ...more });
  fs.writeFileSync(file, JSON.stringify({ resource: { t: { z: block('P/A/Cc', { tags: ['b', 'a'], list: ['b', 'a'], doc: '{"b":1}', text: '{"b":1}', depends_on: ['t.a'] }), a: block('P/B/Cc') } } }));
  const { t } = readTf(file, () => [{ path: ['tags'], kind: 'set' }, { path: ['doc'], kind: 'json' }]).resource;
  assert.deepEqual(Object.keys(t), ['z', 'a']);
  assert.deepEqual(toRecord(t.z), { tags: { '(set)': ['b', 'a'] }, list: ['b', 'a'], doc: { '(json)': { b: 1 } }, text: '{"b":1}', depends_on: { '(set)': ['t.a'] } });
});

describe('the goldens', () => {
  const dir = path.join(__dirname, '..', 'evidence', 'probes');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json') && !f.endsWith('.addresses.json'));
  const strings = (v: unknown, visit: (s: string) => void): void => {
    if (typeof v === 'string') { visit(v); } else if (v && typeof v === 'object') { Object.values(v).forEach(x => strings(x, visit)); }
  };
  for (const f of files) {
    const read = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    const golden: Record<string, Result> = read(f);
    const addresses: Record<string, Inventories> = fs.existsSync(path.join(dir, f.replace('.json', '.addresses.json'))) ? read(f.replace('.json', '.addresses.json')) : {};
    test(`${f}: every synthesized case has addresses, no refused one has`, () => {
      assert.deepEqual(Object.keys(addresses).sort(), Object.keys(golden).filter(n => 'ok' in golden[n]).sort());
    });
    test(`${f}: every HCL template in it is one the comparison parses`, () => strings(golden, s => {
      // not templates of ours: aws-cdk's unresolved tokens, CloudFormation pseudo parameters, the directives in a fixture
      if (/(?<!\$)\$\{(?!Token\[)/.test(s) && !/\$\{AWS::|%\{ /.test(s)) { render(parseTemplate(s)); }
    }));
    test(`${f}: a refusal of the bridge has a category`, () => {
      for (const [name, r] of Object.entries(golden)) { if ('refused' in r) { strings(r.refused, s => assert.doesNotMatch(s, /\[cdktn-bridge\]/, name)); } }
    });
  }
});
