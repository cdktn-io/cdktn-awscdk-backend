/**
 * Token interop.
 *  aws-cdk → cdktn: a foreign token resolver (patched cdktn) claims aws-cdk markers, resolves them with
 *    the owning aws-cdk Stack (through the backend, so to carriers) and translates the carriers with that
 *    stack's materializer. Memoized per (stack, value): the hook must return the same cdktn token on every
 *    pass, and must never return a value it would claim again.
 *  cdktn → aws-cdk: toCdk(v) wraps a cdktn value in an aws-cdk IResolvable whose resolution is the JSON
 *    carrier {t:'tf', id}; the materializer swaps it back for the registered cdktn value.
 */
import * as cdk from 'aws-cdk-lib';
import { IForeignTokenResolver, IResolveContext } from 'cdktn';
import type { IConstruct } from 'constructs';
import { carrier } from './carrier';
import { bridges } from './materialize';

const CDK_STRING = /\$\{Token\[[^\]]*\]\}/;
const CDK_LIST = /#\{Token\[[^\]]*\]\}/;

const memo = new WeakMap<cdk.Stack, Map<any, any>>();
export const interopStats = { claims: 0, translations: 0 };

export const foreignResolver: IForeignTokenResolver = {
  claimsString: (s: string) => CDK_STRING.test(s),
  claimsNumber: (n: number) => cdk.Token.isUnresolved(n),
  claimsList: (l: any[]) => l.some(x => typeof x === 'string' && CDK_LIST.test(x)),
  resolve(value: any, context: IResolveContext) {
    interopStats.claims++;
    const stack = cdk.Stack.of(context.scope as IConstruct);
    const b = bridges.get(stack);
    if (!b) { throw new Error(`[cdktn-bridge] aws-cdk token ${String(value)} used in ${context.scope.node.path}, whose stack is not on the cdktn backend`); }
    let m = memo.get(stack);
    if (!m) { memo.set(stack, m = new Map()); }
    const key = Array.isArray(value) ? `list:${value.join(',')}` : value;
    if (m.has(key)) { return m.get(key); }
    interopStats.translations++;
    const out = b.toTf(stack.resolve(value));
    if (typeof out === 'string' && CDK_STRING.test(out)) {
      throw new Error(`[cdktn-bridge] translation of ${value} is still an aws-cdk token: ${out}`);
    }
    m.set(key, out);
    return out;
  },
};

/** cdktn values passed into aws-cdk; index = carrier id */
export const tfValues: any[] = [];

class TfValue implements cdk.IResolvable {
  public readonly creationStack: string[] = [];
  constructor(private readonly id: number, private readonly kind: 'string' | 'number' | 'list') {}
  public resolve() { return carrier({ t: 'tf', id: this.id, kind: this.kind }); }
  public toString() { return cdk.Token.asString(this); }
}

/** a cdktn value usable in aws-cdk L2 props (skips aws-cdk validators: Token.isUnresolved is true) */
export const toCdk = {
  string(v: string): string { return cdk.Token.asString(new TfValue(tfValues.push(v) - 1, 'string')); },
  number(v: number): number { return cdk.Token.asNumber(new TfValue(tfValues.push(v) - 1, 'number')); },
  list(v: string[]): string[] { return cdk.Token.asList(new TfValue(tfValues.push(v) - 1, 'list')); },
};
