/**
 * Cross-stack references between top-level stacks (design B1): an aws-cdk Export becomes a Terraform output of the
 * producer's root module, and Fn::ImportValue / Fn::GetStackOutput in a consumer becomes a read of that output through
 * one `terraform_remote_state` per producer, configured from the producer's own Terraform backend element (the one
 * the synthesizer's `backend` option created). README "Cross-stack references".
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { TerraformBackend, TerraformRemoteState, TerraformStack, DataTerraformRemoteStateLocal } from 'cdktn';
import { CARRIER, isCarrier } from './carrier';

/** context key giving the value of an export no stack in the app produces: `{ "<export name>": "<value>" }` */
export const IMPORT_VALUES_CONTEXT = '@cdktn/bridge:importValues';

// aws-cdk's own id hashing (core/lib/private, not exported): the bridge recomputes the names stock aws-cdk gives
// to the outputs and exports it generates, so they do not depend on the bridge's internal reference rendering
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { makeUniqueId } = require(path.join(path.dirname(require.resolve('aws-cdk-lib/package.json')), 'core', 'lib', 'private', 'uniqueid'));

/**
 * The CloudFormation rendering of a reference carrier, as stock aws-cdk resolves the same reference: `{"Ref": lid}` or
 * `{"Fn::GetAtt": [lid, attr]}`. Undefined for anything else (no stock equivalent is computed then).
 */
function cfnReferenceOf(x: any): any {
  if (!isCarrier(x)) { return undefined; }
  const n = x[CARRIER] as any;
  if (n.t === 'param') { return { Ref: n.lid }; }
  if (n.t === 'ref') { return n.attr === 'Ref' ? { Ref: n.lid } : { 'Fn::GetAtt': [n.lid, n.attr] }; }
  return undefined;
}

/**
 * aws-cdk names the outputs it generates for references after the resolved reference: `Output` + JSON of the
 * resolved value (Stack.exportValue's `Exports/Output{...}`, a weak reference's `Publish/Output{...}`). Under the
 * bridge that JSON is the carrier, so the construct id, the logical id and the export name would carry the bridge's
 * internal rendering. This is the id stock aws-cdk gives the same output, or undefined for a user's own output.
 */
function stockOutputId(el: cdk.CfnOutput): string | undefined {
  const id = el.node.id;
  if (!id.startsWith('Output{')) { return undefined; }
  let parsed: any;
  try { parsed = JSON.parse(id.slice('Output'.length)); } catch { return undefined; }
  const cfn = cfnReferenceOf(parsed);
  return cfn ? `Output${JSON.stringify(cfn)}` : undefined;
}

/** Stack.allocateLogicalId's default: makeUniqueId over the path below the stack, with the last id replaced */
function logicalIdWith(el: cdk.CfnElement, lastId: string): string {
  const scopes = el.node.scopes;
  const ids = scopes.slice(scopes.indexOf(el.stack) + 1).map(c => c.node.id);
  ids[ids.length - 1] = lastId;
  return makeUniqueId(ids);
}

/** aws-cdk's generateExportName (core/lib/stack.ts) for an output under `scope` with construct id `id` */
function exportNameWith(scope: Construct, id: string): string {
  const stackRelative = cdk.FeatureFlags.of(scope).isEnabled('@aws-cdk/core:stackRelativeExports');
  const stack = cdk.Stack.of(scope);
  const components = [...scope.node.scopes.slice(stackRelative ? stack.node.scopes.length : 2).map(c => c.node.id), id];
  const prefix = stack.stackName ? `${stack.stackName}:` : '';
  const local: string = makeUniqueId(components);
  return prefix + local.slice(Math.max(0, local.length - 255 + prefix.length));
}

/**
 * The names stock aws-cdk gives an output it generated for a reference: its logical id and (for an export) its export
 * name. Each is computed only when recomputing the bridge's own name with aws-cdk's formula gives exactly the name
 * the bridge got (default logical-id allocation, no rename, the same export-name formula); otherwise undefined.
 */
export function stockNames(el: cdk.CfnOutput, lid: string, exportName: string | undefined): { lid?: string; exportName?: string } {
  const sid = stockOutputId(el);
  if (!sid) { return {}; }
  const out: { lid?: string; exportName?: string } = {};
  if (logicalIdWith(el, el.node.id) === lid) { out.lid = logicalIdWith(el, sid); }
  if (exportName !== undefined && el.node.scope && exportNameWith(el.node.scope, el.node.id) === exportName) { out.exportName = exportNameWith(el.node.scope, sid); }
  return out;
}

/** the Terraform working directory of a hosted stack: <stage outdir>/terraform/stacks/<hosted stack id> */
function workingDir(stack: cdk.Stack, tf: TerraformStack): string {
  return path.join(cdk.Stage.of(stack)!.outdir, 'terraform', 'stacks', tf.node.id);
}

/** the type of a backend element (`local`, `s3`, ...), from what it renders */
export function backendType(b: TerraformBackend): string { return Object.keys(b.toTerraform().terraform.backend)[0]; }

/** the producer's backend element: the single source of the remote-state configuration */
export function backendOf(tf: TerraformStack, where: string): TerraformBackend {
  const found = tf.node.findAll().filter(TerraformBackend.isBackend) as TerraformBackend[];
  if (found.length !== 1) { throw new Error(`[cdktn-bridge] ${where}: the producer's Terraform stack ${tf.node.path} has ${found.length} backends (one is needed to read its outputs)`); }
  return found[0];
}

/**
 * A `terraform_remote_state` in the consumer's module that reads the producer's state, derived from the producer's
 * backend. local: the path (and workspace dir) rebased from the producer's working directory to the consumer's (cdktn
 * core's LocalBackend.getRemoteStateDataSource uses the path verbatim, which for a relative path is the consumer's own
 * state). s3: cdktn core's own derivation (bucket, key and the other props copied). Any other backend: a synth error.
 */
export function remoteStateFor(consumer: { cdkStack: cdk.Stack; tfStack: TerraformStack }, producer: { cdkStack: cdk.Stack; tfStack: TerraformStack }, name: string, where: string): TerraformRemoteState {
  const backend = backendOf(producer.tfStack, where);
  const type = backendType(backend);
  if (type === 'local') {
    const cfg = backend.toTerraform().terraform.backend.local;
    const from = workingDir(consumer.cdkStack, consumer.tfStack);
    const to = workingDir(producer.cdkStack, producer.tfStack);
    const rebase = (p: string) => (path.isAbsolute(p) ? p : path.relative(from, path.join(to, p)).split(path.sep).join('/'));
    return new DataTerraformRemoteStateLocal(consumer.tfStack, `RemoteState_${name}`, {
      path: rebase(cfg.path ?? 'terraform.tfstate'),
      workspaceDir: rebase(cfg.workspace_dir ?? 'terraform.tfstate.d'),
      workspace: '${terraform.workspace}',
    });
  }
  if (type === 's3') { return backend.getRemoteStateDataSource(consumer.tfStack, `RemoteState_${name}`, producer.tfStack.node.id); }
  throw new Error(`[cdktn-bridge] ${where}: the producer stack ${producer.cdkStack.node.path} uses the Terraform backend "${type}"; `
    + 'reading its outputs from another stack (cross-stack reference) is supported for the "local" and "s3" backends only');
}

/**
 * A Terraform name for a producer's remote state: its hosted stack id, characters Terraform rejects replaced. Two ids
 * that sanitize alike (`Prod.Data`, `Prod_Data`): the later one gets a short hash of its construct path appended.
 */
export function remoteStateName(tf: TerraformStack, used: Set<string>): string {
  let n = tf.node.id.replace(/[^A-Za-z0-9_-]/g, '_');
  if (!/^[A-Za-z_]/.test(n)) { n = `_${n}`; }
  if (used.has(n)) { n = `${n}_${crypto.createHash('sha256').update(tf.node.path).digest('hex').slice(0, 8)}`; }
  used.add(n);
  return n;
}

/** where CloudFormation export names and stack names are unique: an account (undefined: env-agnostic) and a region */
export interface EnvScope { readonly account?: string; readonly region: string }

/** two scopes that can be the same account and region (an env-agnostic account matches any) */
export function sameEnv(a: EnvScope, b: EnvScope): boolean {
  return a.region === b.region && (a.account === undefined || b.account === undefined || a.account === b.account);
}

/** the path from a consumer's Terraform manifest to the producer's, when the producer is in another Stage's assembly */
export function producerManifest(consumer: cdk.Stack, producer: cdk.Stack): string | undefined {
  const c = cdk.Stage.of(consumer)!, p = cdk.Stage.of(producer)!;
  if (c === p) { return undefined; }
  return path.relative(path.join(c.outdir, 'terraform'), path.join(p.outdir, 'terraform', 'manifest.json')).split(path.sep).join('/');
}

/**
 * After HostedSynthesis: the `imports` of every stack (producer stack and output) next to the `dependencies` cdktn
 * recorded, in <outdir>/terraform/manifest.json, so a deploy tool can order stacks and see the edges.
 */
export function writeImports(manifestFile: string, imports: Record<string, Array<{ producer: string; output: string; manifest?: string }>>) {
  if (!fs.existsSync(manifestFile)) { return; }
  const m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  for (const [id, list] of Object.entries(imports)) {
    if (m.stacks?.[id]) { m.stacks[id].imports = list; }
  }
  fs.writeFileSync(manifestFile, JSON.stringify(m, null, 2));
}
