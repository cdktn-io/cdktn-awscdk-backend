/** Synthesizer option checks that run before any stack is bound. Needs the fork packages, so CI's stock-dependency job skips test/forks. */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { CdktnStackSynthesizer } from '../../src/synthesizer';

test('retainPolicy: the three values are accepted, anything else is refused', () => {
  for (const retainPolicy of [undefined, 'forget', 'record', 'prevent_destroy'] as const) {
    assert.doesNotThrow(() => new CdktnStackSynthesizer({ retainPolicy }));
  }
  for (const bad of ['retain', '', 'Record']) {
    assert.throws(() => new CdktnStackSynthesizer({ retainPolicy: bad as any }), /retainPolicy .*expected 'forget', 'record' or 'prevent_destroy'/);
  }
});
