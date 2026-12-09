/**
 * Deploy-time CloudFormation conditions as Terraform expressions. A deploy-time `Fn::If` becomes `(<bool> ? <a> : <b>)`
 * (`AWS::NoValue` = null), or `provider::cfncompat::condition_if(<bool>, <a>, <b>)` when the branches differ in kind;
 * a list or map that may hold a NoValue is wrapped in a `for` filter, because
 * CloudFormation removes the element while Terraform keeps a null. `HclExpr` writes the whole expression text itself:
 * cdktn re-escapes strings of objects nested inside expressions, so it never sees one.
 */
import { Token, Tokenization, IResolvable, IResolveContext, Lazy } from 'cdktn';
import type { CfnShape } from '@cdktn/awscc/bridge';
import { loadFromCfn } from './awscc';

const { cfnToConfig, cfnText, cfnDocument } = loadFromCfn();

/** a deploy-time `Fn::If`, after val(): `cond` is a bool token, `undefined` branch = AWS::NoValue */
export class IfValue {
  constructor(public readonly cond: any, public readonly a: any, public readonly b: any) {}
}

/** expression-tree nodes rendered by HclExpr (everything else is plain data with cdktn tokens and raw literals) */
/** `opaque`: rendered by condition_if even when the conditional would do (its unknown result carries no refinement) */
class IfNode { constructor(readonly cond: any, readonly a: any, readonly b: any, readonly opaque = false) {} }
class FilterList { constructor(readonly items: any[]) {} }
class FilterMap { constructor(readonly entries: Record<string, any>) {} }
/** a typed branch converted by the runtime (a Produced): resolved once, its output rendered like plain data */
class Converted { constructor(readonly produced: IResolvable, readonly code: string) {} }

export const containsIf = (v: any): boolean =>
  v instanceof IfValue || (Array.isArray(v) && !Token.isUnresolved(v) ? v.some(containsIf) : isPlain(v) && Object.values(v).some(containsIf));
/** may evaluate to AWS::NoValue: a list element or map member that CloudFormation would remove */
export const mayBeNull = (v: any): boolean => v instanceof IfValue && (v.a === undefined || v.b === undefined || mayBeNull(v.a) || mayBeNull(v.b));
const isPlain = (v: any) => v != null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

/**
 * Plain CloudFormation-shaped data (cdktn tokens, raw literal text) → an expression tree: IfValue → IfNode, a list or
 * map that may hold a NoValue → a filter. `scalar` maps leaves (custom-resource properties deliver strings).
 */
export function exprData(v: any, scalar: (x: any) => any = x => x): any {
  if (v instanceof IfValue) { return new IfNode(v.cond, exprData(v.a, scalar), exprData(v.b, scalar)); }
  if (Array.isArray(v) && !Token.isUnresolved(v)) {
    const items = v.map(x => exprData(x, scalar));
    return v.some(mayBeNull) ? new FilterList(items) : items;
  }
  if (isPlain(v)) {
    const entries = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, exprData(x, scalar)]));
    return Object.values(v).some(mayBeNull) ? new FilterMap(entries) : entries;
  }
  return scalar(v);
}

/** a string token for an expression tree (valid in a template position and inside an expression) */
export const exprToken = (tree: any): string => Token.asString(new HclExpr(tree));

export class HclExpr implements IResolvable {
  public readonly creationStack: string[] = [];
  constructor(private readonly tree: any) {}
  public resolve(context: IResolveContext): any {
    const sb = context.suppressBraces;
    context.suppressBraces = true;
    try {
      const expr = hcl(this.tree, context);
      return sb ? expr : `\${${expr}}`;
    } finally { context.suppressBraces = sb; }
  }
  public toString() { return Token.asString(this); }
}

function hcl(x: any, ctx: IResolveContext): string {
  if (x === undefined || x === null) { return 'null'; }
  if (x instanceof IfNode) {
    // Terraform's conditional evaluates only the selected branch (as CloudFormation) and takes null (NoValue: OpenTofu
    // 1.13 returns an unknown result for a provider-function call with a null dynamic argument). Branches of different
    // kinds (object vs string), which it rejects, use condition_if (it evaluates both branches)
    const [c, a, b] = [hcl(x.cond, ctx), hcl(x.a, ctx), hcl(x.b, ctx)];
    return kindOf(x) !== 'mixed' && !x.opaque ? `(${c} ? ${a} : ${b})` : `provider::cfncompat::condition_if(${c}, ${a}, ${b})`;
  }
  if (x instanceof FilterList) { return `[for x in ${hcl(x.items, ctx)} : x if x != null]`; }
  if (x instanceof FilterMap) { return `{for k, x in ${hcl(x.entries, ctx)} : k => x if x != null}`; }
  if (x instanceof Converted) { return hcl(x.produced.resolve(ctx), ctx); }
  if (typeof x === 'string') {
    const t = cfnText(x); // one token, or join() for literal text mixed with tokens; a whole literal stays text
    return Token.isUnresolved(t) ? resolved(t, ctx) : quoted(x);
  }
  if (typeof x === 'number') { return Token.isUnresolved(x) ? resolved(x, ctx) : JSON.stringify(x); }
  if (typeof x === 'boolean') { return String(x); }
  if (Array.isArray(x)) { return Token.isUnresolved(x) ? resolved(x, ctx) : `[${x.map(e => hcl(e, ctx)).join(', ')}]`; }
  if (Tokenization.isResolvable(x)) { return resolved(x, ctx); }
  if (isPlain(x)) {
    return `{${Object.entries(x).filter(([, v]) => v !== undefined).map(([k, v]) => {
      if (Token.isUnresolved(k)) { throw new Error(`[cdktn-bridge] an object key holding a token inside a deploy-time Fn::If is not supported`); }
      return `${quoted(k)} = ${hcl(v, ctx)}`;
    }).join(', ')}}`;
  }
  throw new Error(`[cdktn-bridge] cannot render ${String(x)} inside a deploy-time Fn::If`);
}

/**
 * The kind Terraform's conditional unifies by: primitives convert to each other, objects of any attributes and lists
 * of any elements unify, null with anything. A string token counts as a primitive (the bridge renders references
 * as typed strings), another resolvable is `any`; a wrong guess fails validate loudly ("Inconsistent conditional result types").
 */
type Kind = 'null' | 'primitive' | 'list' | 'object' | 'any' | 'mixed';
const nullable = (x: any): boolean => x === undefined || x === null || (x instanceof IfNode && (nullable(x.a) || nullable(x.b)));
function kindOf(x: any): Kind {
  if (x === undefined || x === null) { return 'null'; }
  if (x instanceof IfNode) {
    const [a, b] = [kindOf(x.a), kindOf(x.b)];
    return a === 'null' ? b : b === 'null' || a === b ? a : 'mixed';
  }
  if (x instanceof FilterList || Array.isArray(x)) { return 'list'; }
  if (x instanceof FilterMap || isPlain(x)) { return 'object'; }
  if (x instanceof Converted) { return x.code[0] === '[' || x.code[0] === '(' ? 'list' : 'object'; }
  if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') { return 'primitive'; }
  return 'any';
}

/** a token inside an expression: its expression text (braces suppressed) */
function resolved(t: any, ctx: IResolveContext): string {
  const r = ctx.resolve(t);
  if (typeof r === 'string') { return r; }
  if (typeof r === 'number' || typeof r === 'boolean') { return String(r); }
  return hcl(r, ctx);
}

/** an HCL quoted string literal: \\ \" control characters escaped, ${ and %{ as the $${ / %%{ escapes */
export function quoted(x: string): string {
  const ESC: Record<string, string> = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
  const q = x.replace(/[\\"\u0000-\u001f]/g, c => ESC[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return `"${q.replace(/\$\{/g, () => '$${').replace(/%\{/g, () => '%%{')}"`;
}

// ---------------------------------------------------------------- typed properties (Cc classes)

/** the type code of a shape-table entry (see the runtime's cfn-shape wire format) */
const codeOf = (entry: any): string | undefined => (entry === 1 ? 's' : typeof entry === 'string' ? entry : Array.isArray(entry) ? entry[0] : undefined);
const inner = (code: string) => code.slice(1, -1);
const hasToken = (v: any): boolean => (typeof v === 'string' ? Token.isUnresolved(v) : Token.isUnresolved(v) || (Array.isArray(v) ? v.some(hasToken) : isPlain(v) && Object.values(v).some(hasToken)));

/**
 * Replaces every deploy-time `Fn::If` in a CloudFormation property bag by an expression token whose branches the
 * runtime converted for that position's type, before `hydrateFromCfn` (which passes such tokens through).
 */
export function typedIfs(shape: CfnShape, bag: Record<string, any>): Record<string, any> {
  if (!containsIf(bag)) { return bag; }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(bag)) { out[k] = walk(shape, codeOf(shape.l[0][k]), v, k); }
  return out;
}

function walk(shape: CfnShape, code: string | undefined, v: any, at: string): any {
  if (!containsIf(v) || code === undefined) { return v; } // unknown property: hydrateFromCfn raises
  if (v instanceof IfValue) { return exprToken(conv(shape, code, v, at)); }
  const k = code[0];
  if ((k === '[' || k === '(') && Array.isArray(v)) {
    // Any If element: filtered (a no-op without NoValue), so that while the condition is unknown the whole list is
    // unknown: awscc's validate reports the required attributes of an unknown struct element of a known list missing.
    // Without NoValue it is a condition_if: the conditional of two non-null values is refined non-null while unknown
    if (v.some(x => x instanceof IfValue)) {
      return exprToken(new FilterList(v.map((x, i) => { const e = conv(shape, inner(code), x, `${at}[${i}]`); return e instanceof IfNode && !nullable(e) ? new IfNode(e.cond, e.a, e.b, true) : e; })));
    }
    return v.map((x, i) => walk(shape, inner(code), x, `${at}[${i}]`));
  }
  if (k === '<' && isPlain(v)) {
    if (Object.values(v).some(mayBeNull)) { return exprToken(new FilterMap(Object.fromEntries(Object.entries(v).map(([a, x]) => [a, conv(shape, inner(code), x, `${at}.${a}`)])))); }
    return Object.fromEntries(Object.entries(v).map(([a, x]) => [a, walk(shape, inner(code), x, `${at}.${a}`)]));
  }
  if (k === '@' && isPlain(v)) {
    const level = shape.l[Number(code.slice(1))];
    return Object.fromEntries(Object.entries(v).map(([a, x]) => [a, walk(shape, codeOf(level[a]), x, `${at}.${a}`)]));
  }
  throw new Error(`[cdktn-bridge] ${shape.t} property ${at}: a deploy-time Fn::If inside a ${k === 'j' ? 'JSON document' : `value of type ${code}`} is not supported`);
}

/** a value at a position of type `code`, as it goes inside an expression (an Fn::If branch or a filtered element) */
function conv(shape: CfnShape, code: string, v: any, at: string): any {
  if (v === undefined) { return undefined; }
  if (v instanceof IfValue) { return new IfNode(v.cond, conv(shape, code, v.a, at), conv(shape, code, v.b, at)); }
  const k = code[0];
  if (k === 's') { return typeof v === 'number' || typeof v === 'boolean' ? String(v) : v; }
  if (k === 'n' || k === 'b') { return one(shape, code, v, at); }
  if (k === 'j') {
    if (containsIf(v)) { throw new Error(`[cdktn-bridge] ${shape.t} property ${at}: a deploy-time Fn::If inside a JSON document is not supported`); }
    return typeof v === 'string' ? v : hasToken(v) ? cfnDocument(v) : cfnDocument(v, { escapeInterpolation: false });
  }
  if ('@[(<'.includes(k)) {
    // nested Ifs become tokens first; literal text mixed with tokens becomes one join() token, so the runtime
    // (escapeInterpolation false: whole literals stay raw, HclExpr quotes them) never splits a literal into an expression
    const ready = joinMixed(walk(shape, code, v, at));
    return new Converted(one(shape, code, Lazy.anyValue({ produce: () => ready }), at, {
      escapeInterpolation: false,
      encodeJson: (d: any) => (hasToken(d) ? cfnDocument(d) : cfnDocument(d, { escapeInterpolation: false })),
    }), code);
  }
  throw new Error(`[cdktn-bridge] ${shape.t} property ${at}: a deploy-time Fn::If on a value of type ${code} is not supported`);
}

/** the runtime's conversion of one value of type `code` (a one-property shape sharing the class's levels; named `at` for errors) */
function one(shape: CfnShape, code: string, v: any, at: string, options = {}): any {
  const s: CfnShape = { v: shape.v, t: shape.t, l: [{ [at]: code }, ...shape.l.slice(1)] };
  return Object.values(cfnToConfig(s, { [at]: v }, options))[0];
}

function joinMixed(v: any): any {
  if (typeof v === 'string') { return Token.isUnresolved(v) && Tokenization.reverseString(v).literals.length ? cfnText(v) : v; }
  if (Array.isArray(v) && !Token.isUnresolved(v)) { return v.map(joinMixed); }
  if (isPlain(v)) { return Object.fromEntries(Object.entries(v).map(([a, x]) => [a, joinMixed(x)])); }
  return v;
}
