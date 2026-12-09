/** The vendored makeUniqueId (src/uniqueid.ts) gives the ids aws-cdk-lib's own copy gives (through Names.uniqueId). */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { App, Names, Token } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { makeUniqueId } from '../src/uniqueid';

const PATHS = [
  ['Bucket'],
  ['My-Bucket_1'],
  ['Vpc', 'PublicSubnet1', 'RouteTable'],
  ['Stack', 'Default', 'Resource'],
  ['Exports', 'Output{"Ref":"Bucket83908E77"}'],
  ['FooBar', 'Bar', 'Resource', 'BarBaz'],
  ['x'.repeat(260)],
  Array.from({ length: 30 }, (_, i) => `Component${i}WithAFairlyLongName`),
];

test('equal to aws-cdk-lib for construct paths', () => {
  for (const ids of PATHS) {
    let scope: Construct = new App();
    for (const id of ids) { scope = new Construct(scope, id); }
    assert.equal(makeUniqueId(ids), Names.uniqueId(scope), ids.join('/'));
  }
});

test('refuses empty and token components', () => {
  assert.throws(() => makeUniqueId(['Default']), /empty set of components/);
  assert.throws(() => makeUniqueId(['A', Token.asString({ resolve: () => 'x' })]), /unresolved tokens/);
});
