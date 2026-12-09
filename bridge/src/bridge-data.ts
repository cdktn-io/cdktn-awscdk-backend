/**
 * Reader for the sidecar JSON from `pnpm bridge-data` (cdktn-awscc, format 1, cdktn-io/awscc 1.112.0), located by
 * `awscc.ts`. Strict: a CFN property or attribute absent from the data is an error, never a snake_case guess.
 */
import * as fs from 'fs';
import * as path from 'path';
import { bridgeDataDir, readBridgeDataIndex } from './awscc';

const DIR = bridgeDataDir();
const index = readBridgeDataIndex(DIR);
const modules = new Map<string, any>();

export const awsccProviderVersion: string = index.awsccProviderVersion;

function moduleFile(mod: string): any {
  if (!modules.has(mod)) { modules.set(mod, JSON.parse(fs.readFileSync(path.join(DIR, index.modules[mod]), 'utf8'))); }
  return modules.get(mod);
}

export interface Generated {
  state: 'generated'; cfnType: string; tfType: string; module: string; className: string; binding: string;
  properties: Record<string, string>; attributes: Record<string, string>;
  ref: { status: string; attributes?: string[]; composite?: boolean; reason?: string };
  coercions: Array<{ path: string; kind: string; cfn?: string }>;
}
export interface Override {
  state: 'override'; kind: 'decompose' | 'aws-provider' | 'cfncompat'; module: string;
  targets: Array<{ property: string; tfType: string; principalKey: string; childCfnType: string }>;
  copiedProperties: string[]; copiedPropertyKeys: Record<string, string>;
  copiedCoercions: Array<{ path: string; kind: string }>;
  ref?: { property: string; attributes: string[] }; noRef?: { reason: string }; noGetAtt?: { names: string[] };
}
export type Entry = Generated | Override;

/** CFN type → router entry; absent = unsupported (hard error, per docs/bridge-data.md) */
export function entryOf(cfnType: string): Entry {
  const t = index.types[cfnType];
  if (!t) { throw new Error(`[cdktn-bridge] ${cfnType} is absent from the bridge-data type index (awscc ${awsccProviderVersion}): unsupported`); }
  const file = moduleFile(t.module);
  if (t.state === 'generated') { return { ...file.resources[cfnType], state: 'generated', cfnType }; }
  return { ...file.overrides[cfnType], state: 'override', module: t.module };
}
export function generated(cfnType: string): Generated {
  const e = entryOf(cfnType);
  if (e.state !== 'generated') { throw new Error(`[cdktn-bridge] ${cfnType} is an override, not a generated type`); }
  return e;
}

export const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());

/** Fn::GetAtt name → tf attribute (may be a dotted path); unknown = error */
export function tfAttr(cfnType: string, attr: string): string {
  const a = generated(cfnType).attributes[attr];
  if (a === undefined) { throw new Error(`[cdktn-bridge] Fn::GetAtt ${cfnType}.${attr}: no awscc attribute in the bridge data`); }
  return a;
}

/** Ref → ordered tf attribute parts (composite = '|'-joined) */
export function refParts(cfnType: string): { attributes: string[]; composite: boolean } {
  const e = generated(cfnType);
  if (e.ref.status !== 'resolved' || !e.ref.attributes) {
    throw new Error(`[cdktn-bridge] Ref on ${cfnType}: ref table status ${e.ref.status} (${e.ref.reason ?? ''})`);
  }
  return { attributes: e.ref.attributes, composite: !!e.ref.composite };
}
