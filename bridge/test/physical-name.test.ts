/**
 * cfnPhysicalName (src/physical-name.ts) past its maximum length: the exact short names are pinned end to end by the
 * round-2 probes (evidence/probes/probes-round2.json, events-rule-name-*).
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { cfnPhysicalName } from '../src/physical-name';

const RULE_NAME = /^[.\-_A-Za-z0-9]{1,64}$/; // EventBridge rule names

test('a long name is cut to the maximum, keeps its readable start and is valid for EventBridge', () => {
  const stack = 'construct-hub-live-dev';
  const name = cfnPhysicalName(stack, 'ConstructHubOrchestrationRegenerateAllDocumentationPerPackageRuleAbCd1234', 64);
  assert.equal(name.length, 64);
  assert.match(name, RULE_NAME);
  assert.ok(name.startsWith(`${stack}-ConstructHubOrchestration`), name);
});

test('names that differ only past the cut stay distinct', () => {
  const lid = (tail: string) => `${'Construct'.repeat(8)}${tail}`;
  const a = cfnPhysicalName('Hub', lid('RuleA'), 64);
  const b = cfnPhysicalName('Hub', lid('RuleB'), 64);
  assert.equal(a.slice(0, 55), b.slice(0, 55)); // the fixture does reach the cut
  assert.notEqual(a, b);
  // the same logical id in two stacks whose names differ only past the cut
  assert.notEqual(cfnPhysicalName(`${'s'.repeat(70)}-a`, 'Rule', 64), cfnPhysicalName(`${'s'.repeat(70)}-b`, 'Rule', 64));
});
