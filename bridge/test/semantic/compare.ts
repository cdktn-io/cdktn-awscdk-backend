/**
 * Compares a recorded probe result with a new one by what it means for the infrastructure.
 *
 * Equal, on purpose:
 * - object key order, in the Terraform JSON and in HCL object expressions;
 * - the spelling of an HCL expression: whitespace, parentheses, string escapes, names of `for` variables, "${x}" for x,
 *   and `join("", [a, b])` for "${a}${b}";
 * - the order of a set: `depends_on`, `ignore_changes`, `replace_triggered_by`, every attribute the awscc schema calls a
 *   set (`(set)`), a list of resource names, the list of losses or warnings;
 * - key order and whitespace of a JSON document in an attribute the schema calls JSON (`(json)`), nowhere else;
 * - the name of a resource, data source or local, when the same construct has a new name everywhere it is used. For a
 *   resource that is NOT harmless (a new address destroys and recreates it): compareAddresses reports it;
 * - the prose of a refusal, loss or warning (`messages.ts` keeps its category and the names in it);
 * - `//` metadata.
 *
 * Everything else differs: values and their JSON type, list order, which resource an expression refers to, a missing or
 * extra resource or data source, `lifecycle`, `depends_on`, a missing or extra loss or warning, a refusal's category,
 * construct path and named property, the names of outputs and variables.
 */
import { Node, parseTemplate, render } from './hcl';

export interface Inventory {
  /** managed resources: address → construct path */
  resources: Record<string, string>;
  variables: string[]; outputs: string[];
}
/** per stack directory */
export type Inventories = Record<string, Inventory>;
export interface Refusal { refused: unknown; with?: unknown }
export interface Synthesized {
  ok: unknown;
  /** per stack: what a renamed local or data source is recognised by, its value and its construct path (or configuration) */
  locals?: Record<string, Record<string, unknown>>; data?: Record<string, Record<string, string>>;
}
export type Result = Refusal | Synthesized;
export interface Difference { at: string; golden?: string; now?: string }

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ------------------------------------------------------------------ renames

/** the old address of each address that only has a new name: same type, same construct (or the only one left of its type) */
function pairAddresses(golden: Record<string, string>, now: Record<string, string>): Map<string, string> {
  const typeOf = (a: string) => a.slice(0, a.lastIndexOf('.'));
  const gone = Object.keys(golden).filter(a => !(a in now)), added = Object.keys(now).filter(a => !(a in golden));
  const pairs = new Map<string, string>();
  const parent = (p: string) => p.slice(0, p.lastIndexOf('/'));
  const rules: Array<(g: string, n: string) => boolean> = [
    (g, n) => golden[g] !== '' && golden[g] === now[n],
    (g, n) => golden[g].includes('/') && parent(golden[g]) === parent(now[n]), // the bridge's own construct id changed
    () => true,
  ];
  for (const same of rules) {
    const free = { gone: gone.filter(g => ![...pairs.values()].includes(g)), added: added.filter(n => !pairs.has(n)) };
    for (const n of free.added) {
      const candidates = free.gone.filter(g => typeOf(g) === typeOf(n) && same(g, n));
      if (candidates.length === 1 && free.added.filter(x => typeOf(x) === typeOf(n) && same(candidates[0], x)).length === 1) { pairs.set(n, candidates[0]); }
    }
  }
  return pairs;
}

/** rewrites new names to the golden's: whole addresses anywhere in a string, bare names as object keys and in name lists */
class Renamer {
  private readonly bare = new Map<string, string>();
  private readonly addresses = new Map<string, string>();
  private pattern?: RegExp;
  constructor(private readonly known: Set<string>) {}

  public add(now: string, golden: string) {
    const was = this.addresses.get(now);
    if (was !== undefined && was !== golden) { return; } // two stacks disagree: left as it is, so it is reported
    this.addresses.set(now, golden);
    const [n, g] = [now, golden].map(a => a.slice(a.lastIndexOf('.') + 1));
    if (n !== g && !this.known.has(n)) { this.bare.set(n, this.bare.has(n) && this.bare.get(n) !== g ? n : g); }
    // longest first, so that A_B is not taken for A; `x.data.T.N` and `data.T.N` are not `T.N`
    this.pattern = new RegExp(`(?<![\\w.-])(${[...this.addresses.keys()].sort((a, b) => b.length - a.length).map(escape).join('|')})(?![\\w-])`, 'g');
  }
  public text(s: string) { return this.pattern ? s.replace(this.pattern, a => this.addresses.get(a)!) : s; }
  public apply(v: any): any {
    if (typeof v === 'string') { return this.text(v); }
    if (Array.isArray(v)) {
      const names = v.length > 0 && v.every(x => typeof x === 'string' && (this.bare.has(x) || this.known.has(x)));
      return v.map(x => (names ? this.bare.get(x) ?? x : this.apply(x)));
    }
    return isObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [this.bare.get(k) ?? this.text(k), this.apply(x)])) : v;
  }
}

const lastSegments = (addresses: string[]) => addresses.map(a => a.slice(a.lastIndexOf('.') + 1));
const localsOf = (r: Result) => ('ok' in r ? r.locals ?? {} : {});
const dataOf = (r: Result) => ('ok' in r ? r.data ?? {} : {});

/** the names a list may hold in any order: addresses, bare names, locals */
function namesOf(inv: Inventories, r: Result): Set<string> {
  const addresses = [...Object.values(inv).map(i => i.resources), ...Object.values(dataOf(r))].flatMap(x => Object.keys(x));
  return new Set([...addresses, ...lastSegments(addresses), ...Object.values(inv).flatMap(i => [...i.variables, ...i.outputs]), ...Object.values(localsOf(r)).flatMap(l => Object.keys(l))]);
}

// ------------------------------------------------------------------ canonical form

type Canonical = { t: 'value'; v: unknown } | { t: 'hcl'; n: Node } | { t: 'list'; items: Canonical[] } | { t: 'bag'; items: Canonical[] } | { t: 'object'; entries: Record<string, Canonical> };

const isMessage = (v: unknown) => isObject(v) && '(message)' in v;

function canonical(v: unknown, names: Set<string>): Canonical {
  if (typeof v === 'string') {
    if (!/[$%]\{/.test(v)) { return { t: 'value', v }; }
    try {
      const n = parseTemplate(v);
      return n.k === 'lit' ? { t: 'value', v: n.v } : { t: 'hcl', n };
    } catch { return { t: 'value', v }; } // not a template of the kind the bridge writes: its text
  }
  if (Array.isArray(v)) {
    const items = v.map(x => canonical(x, names));
    const unordered = v.length > 0 && (v.every(isMessage) || v.every(x => typeof x === 'string' && names.has(x)));
    return { t: unordered ? 'bag' : 'list', items };
  }
  if (isObject(v)) {
    if ('(set)' in v) { return { t: 'bag', items: v['(set)'].map((x: unknown) => canonical(x, names)) }; }
    return { t: 'object', entries: Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== '//' && x !== undefined).map(([k, x]) => [k, canonical(x, names)])) };
  }
  return { t: 'value', v };
}

function show(c: Canonical): string {
  switch (c.t) {
    case 'value': return JSON.stringify(c.v);
    case 'hcl': return render(c.n);
    case 'list': return `[${c.items.map(show).join(', ')}]`;
    case 'bag': return `{${c.items.map(show).sort().join(', ')}} (any order)`;
    case 'object': return `{${Object.keys(c.entries).sort().map(k => `${k}: ${show(c.entries[k])}`).join(', ')}}`;
  }
}

function diffHcl(g: Node, n: Node, at: string, out: Difference[]) {
  if (render(g) === render(n)) { return; }
  const children = (x: Node): Array<[string, Node]> => {
    switch (x.k) {
      case 'call': return x.args.map((a, i) => [`${x.fn}#${i}`, a]);
      case 'concat': return x.parts.map((a, i) => [`"…"#${i}`, a]);
      case 'list': return x.items.map((a, i) => [`[${i}]`, a]);
      case 'obj': return Object.keys(x.entries).sort().map(k => [k, x.entries[k]]);
      case 'cond': return [['if', x.if], ['then', x.then], ['else', x.else]];
      default: return [];
    }
  };
  const a = children(g), b = children(n);
  if (a.length && a.length === b.length && a.every(([name], i) => name === b[i][0])) { a.forEach(([name, x], i) => diffHcl(x, b[i][1], `${at} › ${name}`, out)); return; }
  out.push({ at, golden: render(g), now: render(n) });
}

function diff(g: Canonical | undefined, n: Canonical | undefined, at: string, out: Difference[]) {
  if (!g || !n) { out.push({ at, ...(g ? { golden: show(g) } : {}), ...(n ? { now: show(n) } : {}) }); return; }
  if (g.t === 'object' && n.t === 'object') {
    for (const k of [...new Set([...Object.keys(g.entries), ...Object.keys(n.entries)])].sort()) { diff(g.entries[k], n.entries[k], at ? `${at}.${k}` : k, out); }
  } else if (g.t === 'list' && n.t === 'list' && g.items.length === n.items.length) {
    g.items.forEach((x, i) => diff(x, n.items[i], `${at}[${i}]`, out));
  } else if (g.t === 'bag' && n.t === 'bag') {
    const rest = n.items.map(show);
    const missing = g.items.map(show).filter(x => { const i = rest.indexOf(x); if (i >= 0) { rest.splice(i, 1); } return i < 0; });
    missing.forEach(x => out.push({ at, golden: x }));
    rest.forEach(x => out.push({ at, now: x }));
  } else if (g.t === 'hcl' && n.t === 'hcl') {
    diffHcl(g.n, n.n, at, out);
  } else if (show(g) !== show(n) || (g.t !== n.t && !(g.t === 'bag' && !g.items.length) && !(n.t === 'bag' && !n.items.length))) {
    out.push({ at, golden: show(g), now: show(n) });
  }
}

// ------------------------------------------------------------------ the two checks

/** what the new result means differently; empty when it means the same */
export function compareMeaning(golden: Result, now: Result, goldenInv: Inventories = {}, nowInv: Inventories = {}): Difference[] {
  const out: Difference[] = [];
  const names = namesOf(goldenInv, golden);
  if (!('ok' in golden) || !('ok' in now)) {
    diff(canonical(golden, names), canonical(now, names), '', out);
    return out;
  }
  const renamer = new Renamer(names);
  /** the addresses of a stack in the golden and now: managed resources, data sources */
  const addresses = (stack: string) => [[goldenInv[stack]?.resources, nowInv[stack]?.resources], [dataOf(golden)[stack], dataOf(now)[stack]]].map(([g, n]) => [g ?? {}, n ?? {}]);
  for (const stack of Object.keys(nowInv)) { for (const [g, n] of addresses(stack)) { for (const [to, from] of pairAddresses(g, n)) { renamer.add(to, from); } } }
  pairLocals(golden, now, renamer, names);
  for (const stack of [...new Set([...Object.keys(goldenInv), ...Object.keys(nowInv)])].sort()) {
    const [g, n] = [goldenInv[stack], nowInv[stack]];
    if (!g || !n) { out.push({ at: `stack ${stack}`, ...(g ? { golden: 'synthesized' } : { now: 'synthesized' }) }); continue; }
    for (const [was, is] of addresses(stack)) {
      const have = new Set(Object.keys(is).map(a => renamer.text(a)));
      for (const a of Object.keys(was)) { if (!have.delete(a)) { out.push({ at: `${stack}: ${a}`, golden: 'present' }); } }
      for (const a of have) { out.push({ at: `${stack}: ${a}`, now: 'present' }); }
    }
  }
  const strip = ({ ok, locals }: Synthesized) => ({ ok, ...(locals ? { locals } : {}) });
  diff(canonical(strip(golden), names), canonical(renamer.apply(strip(now)), names), '', out);
  return out;
}

/** a local has no construct: the new name of a local is the one that has the same value (several: in name order) */
function pairLocals(golden: Synthesized, now: Synthesized, renamer: Renamer, names: Set<string>) {
  for (const [stack, locals] of Object.entries(localsOf(now))) {
    const was = localsOf(golden)[stack] ?? {};
    const gone = new Set(Object.keys(was).filter(k => !(k in locals))), added = new Set(Object.keys(locals).filter(k => !(k in was)));
    for (let found = true; found;) {
      found = false;
      for (const n of [...added].sort()) {
        const value = show(canonical(renamer.apply(locals[n]), names));
        const g = [...gone].sort().find(k => show(canonical(was[k], names)) === value);
        if (g !== undefined) { renamer.add(`local.${n}`, `local.${g}`); gone.delete(g); added.delete(n); found = true; }
      }
    }
  }
}

/** the names a user depends on, compared exactly: a changed resource address destroys and recreates the resource */
export function compareAddresses(golden: Inventories, now: Inventories): Difference[] {
  const out: Difference[] = [];
  for (const stack of [...new Set([...Object.keys(golden), ...Object.keys(now)])].sort()) {
    const empty: Inventory = { resources: {}, variables: [], outputs: [] };
    const [g, n] = [golden[stack] ?? empty, now[stack] ?? empty];
    if (!golden[stack] || !now[stack]) { out.push({ at: `stack ${stack}`, ...(golden[stack] ? { golden: 'synthesized' } : { now: 'synthesized' }) }); }
    const pairs = pairAddresses(g.resources, n.resources);
    const renamed = new Map([...pairs].map(([to, from]) => [from, to]));
    for (const a of Object.keys(g.resources)) { if (!(a in n.resources)) { out.push({ at: `${stack}: ${a} (${g.resources[a]})`, golden: a, now: renamed.get(a) }); } }
    for (const a of Object.keys(n.resources)) { if (!(a in g.resources) && !pairs.has(a)) { out.push({ at: `${stack}: ${a} (${n.resources[a]})`, now: a }); } }
    for (const kind of ['variables', 'outputs'] as const) {
      for (const x of g[kind]) { if (!n[kind].includes(x)) { out.push({ at: `${stack}: ${kind}`, golden: x }); } }
      for (const x of n[kind]) { if (!g[kind].includes(x)) { out.push({ at: `${stack}: ${kind}`, now: x }); } }
    }
  }
  return out;
}

const clip = (s: string) => (s.length > 600 ? `${s.slice(0, 600)}… (${s.length} characters)` : s);
export function format(differences: Difference[]): string {
  return differences.map(d => `  ${d.at || '(result)'}\n    golden: ${clip(d.golden ?? '(absent)')}\n    now:    ${clip(d.now ?? '(absent)')}`).join('\n');
}
