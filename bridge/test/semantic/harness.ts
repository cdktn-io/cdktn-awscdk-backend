/**
 * Runs a probe set (`bridge/probes-<set>.ts`) as node:test cases. A probe builds an app, synthesizes it through the
 * bridge and returns the part of the output it is about, or is refused. Each case has two tests:
 *   "keeps its meaning"   the result against evidence/probes/<file>.json (compare.ts says what counts as equal);
 *   "keeps its addresses" resource addresses, variables and outputs against evidence/probes/<file>.addresses.json, exactly.
 *
 * A golden changes only for the cases named in PROBE_UPDATE=<set>/<case>[,...] (meaning) or PROBE_UPDATE_ADDRESSES
 * (addresses); `<set>/*` names a whole set. Neither works in CI, and a crash of the probe itself is never recorded.
 *
 * The files also run as scripts, for the tools that read their output: `tsx probes-<set>.ts <lib|copy> <outdir>`.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import { compareAddresses, compareMeaning, Difference, format, Inventories, Result } from './compare';
import { classifyError } from './messages';
import { inventoryOf, readTf as readFile, Schema, SchemaMark, toRecord } from './record';

const BRIDGE = path.join(__dirname, '..', '..');
process.chdir(BRIDGE); // the probes and their outputs are relative to bridge/
const [srcArg, outArg] = process.argv.slice(2);
export const srcDir = srcArg ?? 'lib';

// ------------------------------------------------------------------ the awscc schema, from the bridge data

const marks = new Map<string, SchemaMark[]>();
function loadSchema() {
  const dir = path.join(path.dirname(require.resolve('@cdktn/awscc/package.json')), 'bridge-data');
  const add = (tfType: string, keys: Record<string, string>, coercions: Array<{ path: string; kind: string }>) => marks.set(tfType, coercions
    .filter(c => c.kind === 'set' || c.kind === 'json-string')
    .map(c => ({ kind: c.kind === 'set' ? 'set' : 'json', path: c.path.replace(/\[\]/g, '').split('.').map(k => keys[k] ?? k) })));
  for (const f of fs.readdirSync(dir).filter(x => x.startsWith('aws-'))) {
    const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const r of Object.values<any>(m.resources)) { add(r.tfType, r.properties, r.coercions); }
    for (const o of Object.values<any>(m.overrides ?? {})) { for (const t of o.targets ?? []) { if (!marks.has(t.tfType)) { add(t.tfType, o.copiedPropertyKeys, o.copiedCoercions); } } }
  }
}
const schema: Schema = t => { if (!marks.size) { loadSchema(); } return marks.get(t) ?? []; };
/** a cdk.tf.json as the probes should read it (record.ts) */
export const readTf = (file: string) => readFile(file, schema);

// ------------------------------------------------------------------ probes

interface Golden { results: Record<string, Result>; addresses: Record<string, Inventories> }
interface Options {
  /** the outcome the case is written for, checked besides the golden */
  expect?: 'OK' | 'ERROR';
  /** the case's assembly; default <outRoot>/<name> */
  outdir?: string;
}

/** an error of JavaScript, the file system or an assertion (`code`), not a refusal */
const isCrash = (e: any) => !(e instanceof Error) || /^(Type|Reference|Range|Syntax)Error$/.test(e.name) || 'code' in e;

/** names of the cases an environment variable allows to change */
function allowed(variable: string, set: string): (name: string) => boolean {
  const list = (process.env[variable] ?? '').split(',').filter(Boolean);
  if (list.length && process.env.CI) { throw new Error(`${variable} is not for CI: goldens change in a reviewed commit`); }
  return name => list.includes(`${set}/${name}`) || list.includes(`${set}/*`);
}

export function probeSet(set: string, file = `probes-${set}`) {
  const outRoot = outArg ?? path.join('out', 'probes', set);
  fs.mkdirSync(outRoot, { recursive: true });
  const files = { results: path.join('evidence', 'probes', `${file}.json`), addresses: path.join('evidence', 'probes', `${file}.addresses.json`) };
  const read = (f: string) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
  const golden: Golden = { results: read(files.results), addresses: read(files.addresses) };
  const names: string[] = [];
  const mayChange = { results: allowed('PROBE_UPDATE', set), addresses: allowed('PROBE_UPDATE_ADDRESSES', set) };

  function accept<K extends keyof Golden>(kind: K, name: string, value: Golden[K][string] | undefined) {
    const all: any = golden[kind];
    if (value === undefined) { delete all[name]; } else { all[name] = value; }
    const ordered = Object.fromEntries([...names, ...Object.keys(all).filter(n => !names.includes(n))].filter(n => n in all).map(n => [n, all[n]]));
    fs.writeFileSync(files[kind], `${JSON.stringify(ordered, null, 1)}\n`);
  }
  function check<K extends keyof Golden>(kind: K, name: string, value: Golden[K][string] | undefined, differences: Difference[], what: string, log: string, accepting: string) {
    if (!differences.length) { return; }
    if (mayChange[kind](name)) { accept(kind, name, value); return; }
    const error = new Error(`${set} ${name}: ${what}\n${format(differences)}\n  If this is intended: ${accepting}, and review the changed golden.${log ? `\n  printed during the synth:\n${log}` : ''}`);
    error.stack = error.message; // where the harness threw says nothing
    throw error;
  }

  /**
   * One case. `body` synthesizes and returns what the case is about; an error it throws is a refusal, unless it is one
   * JavaScript or the file system raises (a crash of the probe), which fails the case.
   */
  function probe(name: string, body: () => unknown, { expect, outdir = path.join(outRoot, name) }: Options = {}) {
    if (names.includes(name)) { throw new Error(`${set}: two probes named ${name}`); }
    names.push(name);
    let memo: { result: Result; inventories: Inventories; log: string } | { crash: unknown } | undefined;
    const run = () => {
      if (!memo) {
        const quiet = capture();
        try {
          const ok = toRecord(body());
          const { inventories, ...names } = inventoryOf(outdir);
          memo = { result: { ok, ...Object.fromEntries(Object.entries(names).filter(([, v]) => Object.keys(v).length)) }, inventories, log: '' };
        } catch (e: any) {
          memo = isCrash(e) ? { crash: e }
            : { result: { refused: classifyError(e.message), ...(e.with !== undefined ? { with: toRecord(e.with) } : {}) }, inventories: {}, log: '' };
        } finally { const log = quiet(); if (memo && 'log' in memo) { memo.log = log; } }
      }
      if ('crash' in memo!) { throw memo.crash; }
      return memo as { result: Result; inventories: Inventories; log: string };
    };
    describe(`${set} ${name}`, () => {
      const moved = (now: Inventories) => compareAddresses(golden.addresses[name] ?? {}, now);
      it('keeps its meaning', () => {
        const { result, inventories, log } = run();
        const got = 'ok' in result ? 'OK' : 'ERROR';
        if (expect && got !== expect) { throw new Error(`${set} ${name}: expected ${expect === 'OK' ? 'a synth' : 'a refusal'}, got ${JSON.stringify(result).slice(0, 1000)}`); }
        const was = golden.results[name];
        const differences = was ? compareMeaning(was, result, golden.addresses[name], inventories) : [{ at: 'no golden yet', now: JSON.stringify(result) }];
        check('results', name, result, differences, 'changed what it deploys or reports', log, `PROBE_UPDATE=${set}/${name}${moved(inventories).length ? ` with PROBE_UPDATE_ADDRESSES=${set}/${name}` : ''}`);
      });
      if (golden.addresses[name] || !golden.results[name] || 'ok' in golden.results[name] || mayChange.addresses(name)) {
        it('keeps its addresses', () => {
          const { result, inventories, log } = run();
          check('addresses', name, 'ok' in result ? inventories : undefined, moved(inventories),
            'changed an address users depend on (a renamed resource is destroyed and recreated, unless a moved block says otherwise)', log, `PROBE_UPDATE_ADDRESSES=${set}/${name}`);
        });
      }
    });
  }

  after(() => { // also when no test of the set ran
    const orphans = [...new Set([...Object.keys(golden.results), ...Object.keys(golden.addresses)])].filter(n => !names.includes(n));
    if (orphans.length) { throw new Error(`${set}: goldens without a probe: ${orphans.join(', ')}`); }
  });
  return { probe, outRoot };
}

/** keeps what aws-cdk and cdktn print during a synth out of the test report; returns it */
function capture(): () => string {
  const lines: string[] = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info, write: process.stderr.write };
  const keep = (...a: unknown[]) => { lines.push(a.join(' ')); };
  Object.assign(console, { log: keep, warn: keep, error: keep, info: keep });
  process.stderr.write = ((s: unknown) => { lines.push(String(s).trimEnd()); return true; }) as typeof process.stderr.write;
  return () => {
    const { write, ...rest } = saved;
    Object.assign(console, rest); process.stderr.write = write;
    return lines.filter(l => l.trim()).join('\n').slice(0, 2000);
  };
}
