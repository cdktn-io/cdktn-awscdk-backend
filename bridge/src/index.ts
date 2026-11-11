/** Public helper API of the bridge (what a `@cdktn/aws-cdk-bridge` package would export). */
import * as cdk from 'aws-cdk-lib';
import type { TerraformStack, TerraformResource } from 'cdktn';
import { bridges, Decomposed, StackBridge } from './materialize';

export { CdktnSynthesisBackend } from './backend';
export { toCdk } from './interop';
export type { Decomposed } from './materialize';

function bridgeOf(stack: cdk.Stack): StackBridge {
  const b = bridges.get(stack);
  if (!b) { throw new Error(`[cdktn-bridge] ${stack.node.path} is not on the cdktn synthesis backend`); }
  return b;
}

/** the cdktn TerraformStack hosted by an aws-cdk Stack: created by the first call (adds a child to the Stack) */
export function terraformStackFor(stack: cdk.Stack): TerraformStack { return bridgeOf(stack).tfStack; }

/** the typed awscc Cc* resource an L1 becomes (a composite of for_each children for decomposed types) */
export function resourceFor<T extends TerraformResource = TerraformResource>(l1: cdk.CfnResource): T | Decomposed {
  return bridgeOf(cdk.Stack.of(l1)).resourceFor(l1) as T | Decomposed;
}

export function reportFor(stack: cdk.Stack) { return bridgeOf(stack).report; }
