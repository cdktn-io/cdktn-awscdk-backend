/** Reads what a synth wrote, keeping what the awscc schema knows about it: which lists are sets, which strings JSON. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Inventories, Synthesized } from './compare';
import { classify } from './messages';

/** an array the schema calls a set; `map` and `filter` keep the class */
export class SetArray<T = any> extends Array<T> {}
/** a string the schema calls a JSON document */
export class JsonText extends String {}

export interface SchemaMark { path: string[]; kind: 'set' | 'json' }
export type Schema = (tfType: string) => SchemaMark[];

const META_SETS: SchemaMark[] = [['depends_on'], ['lifecycle', 'ignore_changes'], ['lifecycle', 'replace_triggered_by']].map(p => ({ path: p, kind: 'set' }));

function mark(holder: any, [key, ...rest]: string[], kind: SchemaMark['kind']): void {
  if (Array.isArray(holder)) { holder.forEach(h => mark(h, [key, ...rest], kind)); return; }
  if (!holder || typeof holder !== 'object' || !(key in holder)) { return; }
  if (rest.length) { mark(holder[key], rest, kind); return; }
  const v = holder[key];
  if (kind === 'set' && Array.isArray(v)) { holder[key] = SetArray.from(v); }
  if (kind === 'json' && typeof v === 'string' && /^\s*[[{]/.test(v)) { try { JSON.parse(v); holder[key] = new JsonText(v); } catch { /* a template */ } }
}

const pathOf = (block: any): string => block?.['//']?.metadata?.path ?? '';
const byPath = (blocks: Record<string, any>) => Object.fromEntries(Object.entries(blocks).sort(([a, x], [b, y]) => {
  const [p, q] = [`${pathOf(x)}\0${a}`, `${pathOf(y)}\0${b}`];
  return p < q ? -1 : p > q ? 1 : 0;
}));

/** a cdk.tf.json, blocks of one type in construct order (so "the first queue" does not depend on names), sets and JSON marked */
export function readTf(file: string, schema: Schema = () => []): any {
  const tf = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const section of ['resource', 'data']) {
    for (const type of Object.keys(tf[section] ?? {})) {
      tf[section][type] = byPath(tf[section][type]);
      for (const block of Object.values(tf[section][type])) { for (const m of [...META_SETS, ...(section === 'resource' ? schema(type) : [])]) { mark(block, m.path, m.kind); } }
    }
  }
  return tf;
}

/** every stack directory under an assembly, nested assemblies (Stages) included */
export function stackDirs(outdir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const assembly of ['', ...fs.readdirSync(outdir).filter(d => d.startsWith('assembly-')).sort()]) {
    const dir = path.join(outdir, assembly, 'terraform', 'stacks');
    if (!fs.existsSync(dir)) { continue; }
    for (const s of fs.readdirSync(dir).sort()) { out[assembly ? `${assembly}/${s}` : s] = path.join(dir, s, 'cdk.tf.json'); }
  }
  return out;
}

export function inventoryOf(outdir: string): { inventories: Inventories } & Required<Pick<Synthesized, 'locals' | 'data'>> {
  const inventories: Inventories = {}, locals: Record<string, Record<string, unknown>> = {}, data: Record<string, Record<string, string>> = {};
  const addresses = (section: any, prefix = '') => Object.fromEntries(Object.entries<any>(section ?? {})
    .flatMap(([type, blocks]) => Object.entries(blocks).map(([name, b]) => [`${prefix}${type}.${name}`, pathOf(b) || JSON.stringify(b)])).sort(([a], [b]) => (a < b ? -1 : 1)));
  for (const [stack, file] of Object.entries(stackDirs(outdir))) {
    const tf = JSON.parse(fs.readFileSync(file, 'utf8'));
    inventories[stack] = { resources: addresses(tf.resource), variables: Object.keys(tf.variable ?? {}).sort(), outputs: Object.keys(tf.output ?? {}).sort() };
    if (Object.keys(tf.locals ?? {}).length) { locals[stack] = tf.locals; }
    if (tf.data) { data[stack] = addresses(tf.data, 'data.'); }
  }
  return { inventories, locals, data };
}

/** a probe's result as the golden file holds it: messages by category, sets and JSON documents named as such, no `//` */
export function toRecord(v: any): unknown {
  if (v instanceof JsonText) { return { '(json)': JSON.parse(v.toString()) }; }
  if (v instanceof SetArray) { return { '(set)': [...v].map(toRecord) }; }
  if (typeof v === 'string') { return classify(v); }
  if (Array.isArray(v)) { return v.map(toRecord); }
  if (v && typeof v === 'object') { return Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== '//' && x !== undefined).map(([k, x]) => [k, toRecord(x)])); }
  return v ?? null;
}
