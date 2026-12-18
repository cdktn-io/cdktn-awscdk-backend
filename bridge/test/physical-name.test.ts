/** cfnPhysicalName (src/physical-name.ts): the names the bridge writes where Cloud Control generates none. */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { cfnPhysicalName } from '../src/physical-name';

const RULE_NAME = /^[.\-_A-Za-z0-9]{1,64}$/; // EventBridge rule names

test('a short name is <stack>-<logical id>', () => {
  assert.equal(cfnPhysicalName('Hub', 'RuleA1B2C3D4', 64), 'Hub-RuleA1B2C3D4');
});

test('a long name is cut to the maximum and still valid for EventBridge', () => {
  const stack = 'construct-hub-live-dev';
  const lid = 'ConstructHubOrchestrationRegenerateAllDocumentationPerPackageRuleAbCd1234';
  const name = cfnPhysicalName(stack, lid, 64);
  assert.equal(name, cfnPhysicalName(stack, lid, 64), 'deterministic');
  assert.equal(name.length, 64);
  assert.match(name, RULE_NAME);
  assert.ok(name.startsWith(`${stack}-ConstructHubOrchestration`), name);
});

test('names that differ only past the cut stay distinct', () => {
  const lid = (tail: string) => `${'Construct'.repeat(8)}${tail}`;
  const a = cfnPhysicalName('Hub', lid('RuleA'), 64);
  const b = cfnPhysicalName('Hub', lid('RuleB'), 64);
  assert.equal(a.slice(0, 55), b.slice(0, 55));
  assert.notEqual(a, b);
  // the same logical id in two stacks whose names differ only past the cut
  assert.notEqual(cfnPhysicalName(`${'s'.repeat(70)}-a`, 'Rule', 64), cfnPhysicalName(`${'s'.repeat(70)}-b`, 'Rule', 64));
});
