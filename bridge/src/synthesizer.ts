/**
 * CdktnStackSynthesizer: nominated by the backend (backend.stackSynthesizer). reusableBind(stack) runs in
 * the aws-cdk Stack constructor and only registers the StackBridge: the hosted TerraformStack is created on
 * first need (materialize, or an explicit terraformStackFor / resourceFor), so the user's Stack has no extra
 * child during construction. synthesize(session) materializes the stack and writes it with HostedSynthesis
 * into <outdir>/terraform once every bound stack of that outdir is done, then detaches the bridge's constructs.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { TerraformStack, TerraformElement, TerraformProvider, TerraformBackend, LocalBackend, HostedSynthesis, Tokenization } from 'cdktn';
import { writeImports } from './crossstack';
import { Construct, IConstruct } from 'constructs';
import { CfncompatProvider } from './gen/providers/cfncompat/provider';
import { StackBridge, bridges, RetainPolicy } from './materialize';
import { foreignResolver } from './interop';
import { awsccProviderVersion } from './bridge-data';
import { assetDestinationsFor, BridgeAssetOptions, StackAssetDestinations } from './assets';
import { requestedSynthesizerOf } from './requested-synthesizer';

/** numeric MAJOR.MINOR.PATCH comparison */
function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] ?? 0) !== (y[i] ?? 0)) { return (x[i] ?? 0) - (y[i] ?? 0); } }
  return 0;
}

/**
 * The awscc version the classes rendered into `tf` were generated from (the highest `providerVersion` of their generator
 * metadata), or the bridge data's when `tf` holds none. They live under the aws-cdk stack `host`, not under `tf`.
 */
function awsccBindingsVersion(host: IConstruct, tf: TerraformStack): string {
  let found: string | undefined;
  for (const c of host.node.findAll()) {
    if (!TerraformElement.isTerraformElement(c) || c.cdktfStack !== tf) { continue; }
    const meta = (c as any).terraformGeneratorMetadata;
    if (meta?.providerName === 'awscc' && meta.providerVersion && (!found || compareVersions(meta.providerVersion, found) > 0)) { found = meta.providerVersion; }
  }
  return found ?? awsccProviderVersion;
}

/** at least the version the classes were generated from (newer patches add attributes), any release of that MAJOR */
function awsccConstraint(version: string): string {
  return `>= ${version}, < ${Number(version.split('.')[0]) + 1}.0.0`;
}

/** @cdktn/awscc ships no provider binding (resource classes only): minimal one here */
class AwsccProvider extends TerraformProvider {
  constructor(scope: Construct, id: string, private readonly region: string, private readonly version: () => string) {
    super(scope, id, {
      terraformResourceType: 'awscc',
      terraformGeneratorMetadata: { providerName: 'awscc' },
      terraformProviderSource: 'cdktn-io/awscc',
    });
  }
  protected synthesizeAttributes() { return { region: this.region }; }
  /** the constraint is read at render time, once every awscc resource of the stack exists */
  public toTerraform(): any {
    const out = super.toTerraform();
    out.terraform.required_providers.awscc.version = this.version();
    return out;
  }
}

export interface CdktnStackSynthesizerOptions extends BridgeAssetOptions {
  /**
   * provider region for env-agnostic stacks only: a stack with a concrete env.region keeps its own (as in
   * CloudFormation); the option is then ignored with a warning. There is no account option: a stack's account is
   * always its own env.account.
   */
  readonly region?: string;
  /** awscc version constraint in required_providers; default ">= X.Y.Z, < (X+1).0.0", X.Y.Z the version the awscc classes were generated from */
  readonly awsccVersion?: string;
  /** cfncompat version pinned in required_providers (the binding says "~> 0.1") */
  readonly cfncompatVersion?: string;
  /**
   * DeletionPolicy Retain|RetainExceptOnCreate|Snapshot: `forget` (default) writes lifecycle.destroy = false (destroy forgets
   * the object; without declared targetVersions the stack targets FORGET_TARGETS), `record` drops it (destroy deletes),
   * `prevent_destroy` writes lifecycle.prevent_destroy. Every case is listed in the report's losses.
   */
  readonly retainPolicy?: RetainPolicy;
  /** throw on missing context (runs without the CDK CLI); default: env CDKTN_BRIDGE_STRICT_CONTEXT=1, else report to manifest.json and defer */
  readonly strictMissingContext?: boolean;
  /**
   * The Terraform backend of each top-level stack, created in its hosted TerraformStack; default: a LocalBackend with
   * `path: terraform.tfstate` (the state next to the stack's cdk.tf.json). The one source of backend configuration:
   * a consumer's terraform_remote_state for a cross-stack reference is derived from the producer's backend element.
   */
  readonly backend?: (tf: TerraformStack, stack: cdk.Stack) => TerraformBackend;
}

export class CdktnStackSynthesizer extends cdk.StackSynthesizer implements cdk.IReusableStackSynthesizer {
  private readonly pending = new Map<string, Set<StackBridge>>();
  /** outdirs with at least one stack that reported missing context: no Terraform output in that pass */
  private readonly deferred = new Set<string>();
  constructor(public readonly options: CdktnStackSynthesizerOptions = {}) {
    super();
    guardStageDeployments();
    // an unknown value would otherwise act as 'record' and delete what the app retains (callers without type checks)
    const rp = options.retainPolicy;
    if (rp !== undefined && !(['forget', 'record', 'prevent_destroy'] as unknown[]).includes(rp)) {
      throw new Error(`[cdktn-bridge] retainPolicy ${JSON.stringify(rp)}: expected 'forget', 'record' or 'prevent_destroy'`);
    }
  }

  public reusableBind(stack: cdk.Stack): cdk.IBoundStackSynthesizer {
    return new BoundCdktnStackSynthesizer(this, stack);
  }
  public addFileAsset(): cdk.FileAssetLocation { throw new Error('[cdktn-bridge] assets are not supported'); }
  public addDockerImageAsset(): cdk.DockerImageAssetLocation { throw new Error('[cdktn-bridge] assets are not supported'); }
  public synthesize(): void { throw new Error('[cdktn-bridge] use through reusableBind'); }

  /** "after all stacks": HostedSynthesis once the last bound stack of the assembly has materialized */
  public deferStack(b: StackBridge, session: cdk.ISynthesisSession) {
    this.deferred.add(session.outdir);
    b.report.warnings.push('context lookups pending: Terraform output deferred (reported in manifest.json missing)');
    this.stackDone(b, session);
  }

  public stackDone(b: StackBridge, session: cdk.ISynthesisSession) {
    // nested stacks are part of their root's group (flattened): only top-level stacks are counted and written
    const all = [...bridges.values()].filter(x => x.synthesizer === this && !x.parentBridge && cdk.Stage.of(x.cdkStack) === cdk.Stage.of(b.cdkStack));
    const done = this.pending.get(session.outdir) ?? new Set();
    done.add(b);
    this.pending.set(session.outdir, done);
    if (all.every(x => done.has(x)) && !this.deferred.has(session.outdir)) {
      linkDependencies(all);
      const restore = maskForeignValidations(all.map(x => x.cdkStack));
      try {
        HostedSynthesis.synth(all.map(x => x.tfStack), { outdir: path.join(session.outdir, 'terraform') });
      } catch (e: any) {
        // core's message names lifecycle destroy, which the user did not write: say where it comes from
        if (e instanceof Error && e.message.includes('The lifecycle destroy argument')) {
          e.message += `\n[cdktn-bridge] lifecycle destroy = false is how retainPolicy 'forget' (the default) maps a retaining DeletionPolicy: declare targetVersions `
            + `terraform "${FORGET_TARGETS.terraform}" and opentofu "${FORGET_TARGETS.opentofu}" (or narrower), or pass retainPolicy 'record' or 'prevent_destroy' to the backend`;
        }
        throw e;
      } finally { restore(); }
      writeImports(path.join(session.outdir, 'terraform', 'manifest.json'),
        Object.fromEntries(all.map(x => [x.tfStack.node.id, (x.report.imports ?? []).map(i => ({ producer: i.producer, output: i.output, ...(i.manifest ? { manifest: i.manifest } : {}) }))])));
      emitDeployables(all, session);
      // out of the aws-cdk tree again: tree.json (written after the stacks) shows only the user's constructs
      for (const x of all) { x.detach(); }
    }
  }
}

/**
 * The stack dependencies aws-cdk recorded (addStackDependency, including the ones a cross-stack reference adds) become
 * cdktn stack dependencies, so the Terraform manifest's `dependencies` give the deploy order. An import whose producer
 * aws-cdk did not record as a dependency (a literal Fn.importValue, a cross-account weak reference) gets one, with a warning.
 */
function linkDependencies(all: StackBridge[]) {
  for (const x of all) {
    for (const d of x.cdkStack.dependencies) {
      const db = bridges.get(d);
      if (db && all.includes(db)) { x.tfStack.addDependency(db.tfStack); continue; }
      x.report.warnings.push(`stack dependency on ${d.node.path} not in the Terraform manifest: not a bridged stack of the same Stage`);
    }
    for (const p of x.producers) {
      if (x.cdkStack.dependencies.includes(p.cdkStack)) { continue; }
      if (!all.includes(p)) {
        // a literal Fn.importValue of another Stage's export: aws-cdk cannot record a dependency across Stages
        x.report.warnings.push(`reads outputs of ${p.cdkStack.node.path}, which is in another Stage's assembly: not in this Terraform manifest's dependencies (the imports entry names the producer's manifest); deploy that Stage first`);
        continue;
      }
      x.report.warnings.push(`reads outputs of ${p.cdkStack.node.path}, on which aws-cdk recorded no stack dependency: added to the Terraform manifest only`);
      try {
        x.tfStack.addDependency(p.tfStack);
      } catch (e: any) {
        if (!/circular dependency/.test(String(e?.message))) { throw e; }
        const names = (st: StackBridge, from: StackBridge) => (st.report.imports ?? []).filter(i => i.producer === from.tfStack.node.id).map(i => i.export ?? i.output).join(', ');
        throw new Error(`[cdktn-bridge] ${x.cdkStack.node.path} imports ${names(x, p)} from ${p.cdkStack.node.path}, which depends on ${x.cdkStack.node.path} `
          + `(directly or through other stacks${p.producers.has(x) ? `; it imports ${names(p, x)}` : ''}): a circular dependency. `
          + 'Neither stack can be deployed first (CloudFormation could not deploy them either: an export must exist before its import)');
      }
    }
  }
}

/**
 * The targetVersions of a stack under retainPolicy 'forget' that declares none: core rejects lifecycle.destroy = false
 * under its default targets, and writes these into the settings files. They are core's floors: the first releases that
 * plan the replacement of such a resource (terraform#39088, opentofu#4324).
 */
export const FORGET_TARGETS = { terraform: '>=1.16.3', opentofu: '>=1.12.4' } as const;

/** The engine id the CDK CLI dispatches `cdk:deployable` artifacts of this backend to (engine/ in this repository) */
export const DEPLOYMENT_ENGINE_ID = 'terraform';

/**
 * One `cdk:deployable` artifact per top-level stack, so the CDK CLI lists, orders and deploys it through a deployment
 * engine. aws-cdk-lib's bundled schema predates the type: it is written as a plain string, which aws-cdk-lib only
 * rejects when it validates the manifest it writes (TESTING_CDK=1). Written only once the Terraform output exists.
 */
function emitDeployables(all: StackBridge[], session: cdk.ISynthesisSession) {
  const byTf = new Map(all.map(x => [x.tfStack, x]));
  for (const x of all) {
    const st = x.cdkStack;
    const entry = ['terraform', 'stacks', x.tfStack.node.id].join('/');
    const dir = path.join(session.outdir, entry);
    refuseLocalState(x, dir);
    const config = readJson(path.join(dir, 'cdk.tf.json')) ?? {};
    const requiredVersion = (file: string) => readJson(path.join(dir, file))?.terraform?.required_version as string | undefined;
    const dependencies = x.tfStack.dependencies.map(d => byTf.get(d)?.cdkStack.artifactId).filter((d): d is string => !!d);
    // the asset manifest is a dependency, so the CDK CLI publishes the stack's assets before the engine applies it
    if (x.report.assetManifest) { dependencies.push(x.report.assetManifest); }
    const properties = {
      engine: DEPLOYMENT_ENGINE_ID,
      entry,
      stackName: st.stackName,
      tags: st.tags.tagValues(),
      engineProperties: {
        requiredVersions: { terraform: requiredVersion('settings.tf.json'), opentofu: requiredVersion('settings.tofu.json') },
        backend: Object.keys(config.terraform?.backend ?? { local: {} })[0],
        outputs: Object.keys(config.output ?? {}),
      },
    };
    session.assembly.addArtifact(st.artifactId, {
      type: 'cdk:deployable' as any,
      // the provider region: an env-agnostic stack still deploys where its provider configuration points
      environment: `aws://${cdk.Token.isUnresolved(st.account) ? 'unknown-account' : st.account}/${x.region}`,
      displayName: st.node.path,
      dependencies,
      properties: properties as any,
    });
  }
}

function readJson(file: string): any {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
}

/**
 * Workaround for cdktn core: a hosted stack's validation pass (`runAllValidations`) calls `node.validate()` on every
 * construct of the host subtree, so aws-cdk validations run a second time. Some are not idempotent (integ-tests'
 * IntegTestCase calls attachCustomSynthesis: "Cannot redefine property"). aws-cdk already validated its constructs
 * in this synth, so during HostedSynthesis only cdktn constructs (stacks, elements and their subtrees) validate.
 */
function maskForeignValidations(stacks: cdk.Stack[]): () => void {
  const masked = new Set<IConstruct>();
  const visit = (c: IConstruct, cdktn: boolean) => {
    const own = cdktn || TerraformStack.isStack(c) || TerraformElement.isTerraformElement(c);
    if (!own && !masked.has(c)) {
      Object.defineProperty(c.node, 'validate', { value: () => [], configurable: true, writable: true });
      masked.add(c);
    }
    for (const child of c.node.children) { visit(child, own); }
  };
  for (const s of stacks) { visit(s, false); }
  return () => { for (const c of masked) { delete (c.node as any).validate; } };
}

/**
 * The hosted TerraformStack's construct id, which also names <outdir>/terraform/stacks/<id>: the artifact id, or
 * `<artifactId>-terraform` when the user's Stack already has a child of that name (created on first need, so the
 * user's children exist by then; an id the user adds after an early terraformStackFor still collides).
 */
function hostedStackId(stack: cdk.Stack): string {
  let id = stack.artifactId;
  for (let n = 1; stack.node.tryFindChild(id); n++) { id = `${stack.artifactId}-terraform${n > 1 ? n : ''}`; }
  return id;
}

const PIPELINE_BASE = 'aws-cdk-lib.pipelines.PipelineBase';
const isPipeline = (c: IConstruct) => {
  for (let p = Object.getPrototypeOf(c); p; p = Object.getPrototypeOf(p)) { if (p.constructor?.[Symbol.for('jsii.rtti')]?.fqn === PIPELINE_BASE) { return true; } }
  return false;
};

const GUARDED = Symbol.for('@cdktn/awscdk-backend.stageDeploymentGuard');

/**
 * `addStage` (pipeline or wave) runs StageDeployment.fromStage, which synthesizes the Stage and turns its CloudFormation
 * stack artifacts into CloudFormation deploy actions. This backend writes none, so fromStage of a Stage holding bridged
 * stacks is refused before it synthesizes. Patched on the aws-cdk-lib this package resolves, which the app must share.
 */
function guardStageDeployments() {
  const { StageDeployment } = require('aws-cdk-lib/pipelines') as typeof import('aws-cdk-lib/pipelines');
  if ((StageDeployment as any)[GUARDED]) { return; }
  const original = StageDeployment.fromStage;
  Object.defineProperty(StageDeployment, GUARDED, { value: true });
  StageDeployment.fromStage = function (stage, props) {
    const bridged = stage.node.findAll().find(c => cdk.Stack.isStack(c) && bridges.has(c));
    if (bridged) {
      throw new Error(`[cdktn-bridge] ${stage.node.path} is passed to a pipeline's addStage, which deploys its stacks with CloudFormation actions; `
        + `its stacks (${bridged.node.path}, ...) synthesize to Terraform. Do not pass the Stage to addStage: deploy it from a wave step with `
        + `new TerraformDeployStep('Deploy', { pipeline, deploy: stage, ... }) from '@cdktn/awscdk-backend/pipelines' (docs/pipelines.md)`);
    }
    return original.call(this, stage, props);
  };
}

/**
 * The generated SelfMutate step runs the stock CDK CLI (`npm install -g aws-cdk`, `cdk deploy`), which cannot deploy
 * a stack of this backend: refused, with the replacement named.
 */
function refuseSelfMutation(b: StackBridge) {
  const own = new Set(b.group.map(x => x.cdkStack as IConstruct));
  for (const p of b.cdkStack.node.findAll()) {
    if (!isPipeline(p) || !own.has(cdk.Stack.of(p)) || (p as any).selfMutationEnabled !== true) { continue; }
    throw new Error(`[cdktn-bridge] ${p.node.path} has selfMutation on: its SelfMutate step runs the stock CDK CLI, which cannot deploy `
      + `${b.cdkStack.node.path} (a Terraform configuration). Set selfMutation: false and add TerraformDeployStep.addSelfUpdateWave(pipeline, { ... }) `
      + `from '@cdktn/awscdk-backend/pipelines' before the other waves (docs/pipelines.md)`);
  }
}

/** Stages and stacks a pipeline step deploys (TerraformDeployStep), with the step id: their state must outlive the build container */
export const remoteStateRequired = new WeakMap<IConstruct, string>();

function refuseLocalState(b: StackBridge, dir: string) {
  const by = b.cdkStack.node.scopes.map(s => remoteStateRequired.get(s)).find(x => x);
  if (!by) { return; }
  const backend = Object.keys(readJson(path.join(dir, 'cdk.tf.json'))?.terraform?.backend ?? { local: {} })[0];
  if (backend !== 'local') { return; }
  throw new Error(`[cdktn-bridge] ${b.cdkStack.node.path} is deployed by the pipeline step ${by} but has the local backend: its state would `
    + 'be lost with the CodeBuild container. Give the synthesizer a remote backend (option `backend`, e.g. cdktn S3Backend)');
}

class BoundCdktnStackSynthesizer extends cdk.StackSynthesizer {
  private readonly assetManifest = new cdk.AssetManifestBuilder();
  /** asset destinations, fixed when the stack binds as DefaultStackSynthesizer.bind fixes them (qualifier context included) */
  private readonly dest: StackAssetDestinations;
  constructor(private readonly parent: CdktnStackSynthesizer, stack: cdk.Stack) {
    super();
    this.bind(stack);
    // an explicit `synthesizer` prop of the stack: its asset destinations win over the backend's (requested-synthesizer.ts)
    const requested = requestedSynthesizerOf(stack);
    this.dest = assetDestinationsFor(stack, { ...parent.options, ...requested?.assetOptions });
    if (stack.nested) {
      // a NestedStack (bound by the seam with `nested` true, after its parent): flattened into the root's TerraformStack
      const pb = bridges.get(stack.nestedStackParent!);
      if (!pb) { throw new Error(`[cdktn-bridge] nested stack ${stack.node.path}: its parent ${stack.nestedStackParent!.node.path} is not on the cdktn backend`); }
      new StackBridge(parent, stack, () => pb.tfStack, { region: pb.region, concreteRegion: pb.concreteRegion, retainPolicy: parent.options.retainPolicy ?? 'forget' }, pb);
      return;
    }
    // set here, in the Stack constructor, because construct context cannot be set once the stack has children
    if ((parent.options.retainPolicy ?? 'forget') === 'forget' && stack.node.tryGetContext('targetVersions') === undefined) {
      stack.node.setContext('targetVersions', FORGET_TARGETS);
    }
    const concreteRegion = cdk.Token.isUnresolved(stack.region) ? undefined : stack.region;
    const region = concreteRegion ?? parent.options.region;
    if (!region) { throw new Error(`[cdktn-bridge] ${stack.node.path} is env-agnostic: pass a provider region`); }
    const createTf = () => {
      const tf = TerraformStack.attachToHost(stack, new TerraformStack(stack, hostedStackId(stack)));
      if (parent.options.backend) { parent.options.backend(tf, stack); } else { new LocalBackend(tf, { path: 'terraform.tfstate' }); }
      new AwsccProvider(tf, 'awscc', region, () => parent.options.awsccVersion ?? awsccConstraint(awsccBindingsVersion(stack, tf)));
      new CfncompatProvider(tf, 'cfncompat', { region });
      tf.addOverride('terraform.required_providers.cfncompat.version', parent.options.cfncompatVersion ?? '0.4.0');
      return tf;
    };
    const b = new StackBridge(parent, stack, createTf, { region, concreteRegion, retainPolicy: parent.options.retainPolicy ?? 'forget' });
    b.report.warnings.push(...requested?.notes ?? []);
    if (concreteRegion && parent.options.region && parent.options.region !== concreteRegion) {
      b.report.warnings.push(`synthesizer region option ${parent.options.region} ignored: ${stack.node.path} has a concrete env region ${concreteRegion}, which wins as in CloudFormation`);
    }
    Tokenization.registerForeignTokenResolver(foreignResolver);
  }
  /**
   * file assets, as CliCredentialsStackSynthesizer does: recorded in <artifactId>.assets.json (no publishing role,
   * no bootstrap-version check), published by the asset pipeline before apply. Env-agnostic placeholders in the
   * returned location become Fn::Sub, which the backend renders with cfncompat's sub and pseudo parameters.
   */
  public addFileAsset(asset: cdk.FileAssetSource): cdk.FileAssetLocation {
    // a nested stack's assets go to its root's asset manifest (one publish step per Terraform module)
    if (this.boundStack.nested) { return this.rootSynthesizer().addFileAsset(asset); }
    if (asset.executable) { throw new Error(`[cdktn-bridge] executable file assets are not supported (${asset.displayName ?? asset.sourceHash} in ${this.boundStack.node.path})`); }
    const dest = this.assetManifest.defaultAddFileAsset(this.boundStack, asset, { bucketName: this.dest.bucketName, bucketPrefix: this.dest.bucketPrefix }, { displayName: asset.displayName });
    bridges.get(this.boundStack)!.report.assets.push({ sourceHash: asset.sourceHash, packaging: asset.packaging ?? 'zip', displayName: asset.displayName, bucketName: dest.bucketName, objectKey: dest.objectKey });
    return this.cloudFormationLocationFromFileAsset(dest);
  }
  /**
   * Docker image assets, with the same decisions as addFileAsset: a stock `dockerImages` entry without the image
   * publishing role, pushed by the asset pipeline to the bootstrap ECR repository before apply. The returned
   * repository name / image URI are DefaultStackSynthesizer's (`<account>.dkr.ecr.<region>.<urlSuffix>/<repo>:<tag>`).
   */
  public addDockerImageAsset(asset: cdk.DockerImageAssetSource): cdk.DockerImageAssetLocation {
    if (this.boundStack.nested) { return this.rootSynthesizer().addDockerImageAsset(asset); }
    const dest = this.assetManifest.defaultAddDockerImageAsset(this.boundStack, asset, {
      repositoryName: this.dest.repositoryName,
      dockerTagPrefix: this.dest.dockerTagPrefix,
    }, { displayName: asset.displayName });
    const r = bridges.get(this.boundStack)!.report;
    (r.images ??= []).push({ sourceHash: asset.sourceHash, source: asset.executable ? 'executable' : 'directory', displayName: asset.displayName, repositoryName: dest.repositoryName, imageTag: dest.imageTag });
    return this.cloudFormationLocationFromDockerImageAsset(dest);
  }

  /**
   * aws-cdk reads this only for a cross-account reference (refs.ts: a weak Fn::GetStackOutput with a role in the
   * producer's account). The bridge reads producer outputs from Terraform state and assumes no role: a clear error
   * here instead of aws-cdk's advice to use a CloudFormation synthesizer.
   */
  public override get cloudFormationExecutionRole(): string | undefined {
    throw new Error(`[cdktn-bridge] ${this.boundStack.node.path} references a stack in another account: cross-account references are not supported `
      + '(aws-cdk renders them as Fn::GetStackOutput through an IAM role in the producer account; the bridge reads outputs from the producer\'s Terraform state and assumes no role)');
  }

  /**
   * Removes the file assets published to `objectKey` (a resource the bridge does not emit: the CfnJson provider's
   * handler). AssetManifestBuilder has no removal API: its `files` map is edited, and left alone if it has another shape.
   */
  public dropFileAsset(objectKey: string): void {
    const files = (this.assetManifest as any).files;
    if (!files || typeof files !== 'object') { return; }
    for (const [id, e] of Object.entries<any>(files)) {
      const dests = Object.values<any>(e.destinations ?? {});
      if (dests.length && dests.every(d => d.objectKey === objectKey)) { delete files[id]; }
    }
    const r = bridges.get(this.boundStack)!.report;
    r.assets = r.assets.filter(a => a.objectKey !== objectKey);
  }

  private rootSynthesizer(): BoundCdktnStackSynthesizer {
    const root = bridges.get(this.boundStack)!.root.cdkStack;
    if (!(root.synthesizer instanceof BoundCdktnStackSynthesizer)) { throw new Error(`[cdktn-bridge] ${root.node.path} is not bound to the cdktn synthesizer`); }
    return root.synthesizer;
  }

  public synthesize(session: cdk.ISynthesisSession): void {
    const b = bridges.get(this.boundStack)!;
    // a nested stack is materialized and written by its root, which synthesizes after it (post-order)
    if (b.parentBridge) { return; }
    refuseSelfMutation(b);
    const strict = this.parent.options.strictMissingContext ?? process.env.CDKTN_BRIDGE_STRICT_CONTEXT === '1';
    const missing = b.group.flatMap(x => cdk.SynthesisBackendSupportBeta1.missingContext(x.cdkStack));
    if (missing.length && !strict) {
      // like the CloudFormation synthesizer: report to manifest.json `missing` so the CDK CLI runs the lookups and
      // re-runs the app. The values are dummies in this pass, so no cdk.tf.json (a dummy-valued file must not look real).
      for (const m of missing) { session.assembly.addMissing(m); }
      this.parent.deferStack(b, session);
      return;
    }
    const t0 = performance.now();
    b.materialize();
    b.report.ms.materialize = performance.now() - t0;
    // registered as an orphan cdk:asset-manifest artifact: no CloudFormation stack artifact depends on it
    if (this.assetManifest.hasAssets) { b.report.assetManifest = this.assetManifest.emitManifest(this.boundStack, session); }
    const t1 = performance.now();
    this.parent.stackDone(b, session);
    b.report.ms.hostedSynth = performance.now() - t1;
  }
}
