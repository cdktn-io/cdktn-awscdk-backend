/**
 * Per-stack bridge: at synth, every synthesizing aws-cdk L1 becomes a TYPED Cc* instance created as a
 * child of that L1 (shared tree; logical id overridden to the CFN logical id). Carriers become cdktn
 * tokens here; the typed class is then filled by the runtime's `hydrateFromCfn`, which owns property
 * naming, coercion and literal escaping and rejects anything it cannot represent (CfnShapeError).
 * Deliberate approximations are recorded in report.losses.
 */
import * as cdk from 'aws-cdk-lib';
import { TerraformStack, TerraformElement, TerraformDataSource, TerraformResource, TerraformOutput, TerraformVariable, TerraformIterator, TerraformLocal, TerraformRemoteState, DataResource, Token, Fn, dependable, IResolvable, IResolveContext } from 'cdktn';
import { RegionInfo } from 'aws-cdk-lib/region-info';
import { CfncompatProviderFunctions } from './gen/providers/cfncompat/provider-functions';
import { DataCfncompatPseudoParameters } from './gen/providers/cfncompat/data-cfncompat-pseudo-parameters';
import { DataCfncompatAvailabilityZones } from './gen/providers/cfncompat/data-cfncompat-availability-zones';
import { DataCfncompatSsmParameterListValue } from './gen/providers/cfncompat/data-cfncompat-ssm-parameter-list-value';
import { DataCfncompatSsmParameterValue } from './gen/providers/cfncompat/data-cfncompat-ssm-parameter-value';
import { CustomResource as CfncompatCustomResource } from './gen/providers/cfncompat/custom-resource';
import { responseBucketFor, signalBucketFor } from './assets';
// the TypeScript-only runtime entry point (`@cdktn/awscc/bridge`), located by awscc.ts
import type { CfnShape } from '@cdktn/awscc/bridge';
import { loadAwsccModule, loadFromCfn } from './awscc';
import { entryOf, generated, tfAttr, refParts, camel, Generated, Override } from './bridge-data';
import { isCarrier, carrier, concatOf, CARRIER, Node, Kind } from './carrier';
import { IfValue, HclExpr, containsIf, mayBeNull, exprData, exprToken, typedIfs } from './conditions';
import { tfValues } from './interop';
import { cfnPhysicalName } from './physical-name';
import type { CdktnStackSynthesizer } from './synthesizer';
import { IMPORT_VALUES_CONTEXT, EnvScope, producerManifest, remoteStateFor, remoteStateName, sameEnv, stockNames } from './crossstack';
import type { IConstruct } from 'constructs';
import { DROP_UNSUPPORTED_POLICIES_CONTEXT, WAIT_CONDITION_TYPES, ASG_DEPENDENTS, REPLACE_TRIGGERS, SIZE_ATTRIBUTES, POLICY_FLAGS, DEPLOY_TIME, PolicyPlan, cfnBool, cfnTrue, dropLoss, planPolicies, unsupportedMessage, UPDATE_POLICY_CFNCOMPAT_VERSION, UPDATE_POLICY_RESOURCE } from './policies';
import { CfncompatAutoscalingUpdatePolicy } from './update-policy';
import { CfncompatWaitCondition, CfncompatWaitConditionHandle, CREATE_ONLY, HANDLE_EXPIRES_IN, METADATA_DIR, Problem, RewriteContext, SIGNALS_CFNCOMPAT_VERSION, TARGET_TYPES,
  USER_DATA_LIMIT, USER_DATA_PATHS, URL_BUDGET, WAIT_RESOURCE, mentionsHelpers, rewriteUserData, timeoutSeconds, userDataFrom, userDataParts } from './signals';

const { CfnShapeError, cfnShapeOf, hydrateFromCfn, cfnText, cfnDocument } = loadFromCfn();
const ccModules = new Map<string, any>();
export function ccClass(e: Generated): any {
  if (!ccModules.has(e.module)) { ccModules.set(e.module, loadAwsccModule(e.module)); }
  const k = ccModules.get(e.module)[e.className];
  if (!k) { throw new Error(`[cdktn-bridge] ${e.binding} not exported by awscc ${e.module}`); }
  return k;
}

export const bridges = new Map<cdk.Stack, StackBridge>();

/** what a retaining DeletionPolicy becomes (synthesizer option retainPolicy, docs/removal-policy.md) */
export type RetainPolicy = 'forget' | 'record' | 'prevent_destroy';

export interface BridgeReport {
  /** CFN logical id → [CFN type, Terraform addresses] */
  mapping: Record<string, { type: string; tf: string[]; path: string }>;
  outputs: string[];
  parameters: Record<string, string>;
  losses: string[];
  warnings: string[];
  ms: Record<string, number>;
  /** file assets recorded in the asset manifest (published outside Terraform, before apply) */
  assets: Array<{ sourceHash: string; packaging: string; displayName?: string; bucketName: string; objectKey: string }>;
  /** Docker image assets recorded in the same manifest (built and pushed to ECR outside Terraform, before apply) */
  images?: Array<{ sourceHash: string; source: 'directory' | 'executable'; displayName?: string; repositoryName: string; imageTag: string }>;
  /** artifact id of the emitted asset manifest (<id>.json in the assembly) */
  assetManifest?: string;
  /** CFN condition → how it was decided: `true`/`false` at synth, or the Terraform local holding the expression */
  conditions?: Record<string, string>;
  /** NestedStacks flattened into this stack's Terraform module: CfnStack logical id → path, name prefix, AWS::StackName */
  nestedStacks?: Record<string, { path: string; prefix: string; stackName: string }>;
  /** exports of this stack (and its flattened nested stacks): export name → the Terraform output holding the value */
  exports?: Record<string, { output: string; name: 'user' | 'stock-equivalent' | 'bridge'; sensitive?: boolean }>;
  /** raw user-data bytes after the signal rewrite (signals.ts): logical id of the instance, template or configuration → bytes */
  userDataBytes?: Record<string, number>;
  /** holders whose user data also carries values known only at deploy (counted as 0 bytes in userDataBytes) */
  userDataUnknown?: Record<string, number>;
  /** outputs of other stacks this stack reads (terraform_remote_state): producer = its Terraform stack id */
  imports?: Array<{ producer: string; producerStack: string; output: string; export?: string; via: 'Fn::ImportValue' | 'Fn::GetStackOutput'; manifest?: string }>;
  /** Fn::ImportValue names no stack in the app exports, valued by context IMPORT_VALUES_CONTEXT */
  importValues?: Record<string, string>;
}

/** an output another stack can read: every output of a top-level stack, the exported ones of its nested stacks */
export interface OutputEntry {
  readonly owner: StackBridge;
  readonly el: cdk.CfnOutput;
  /** the CloudFormation logical id */
  readonly lid: string;
  /** the Terraform output name */
  readonly tf: string;
  /** the export name the template carries; stockExportName: what stock aws-cdk names the same export (generated exports) */
  readonly exportName?: string;
  readonly stockExportName?: string;
  /** exported under a name only known at deploy (it refers to a resource): no import can find it by name at synth */
  readonly exportNameUnknown?: boolean;
  /** the value refers to a NoEcho parameter: a sensitive output, read as sensitive() */
  readonly sensitive: boolean;
}

/** AWS::StackName is at most 128 characters */
const MAX_STACK_NAME = 128;

/** The name of a stack created inside another (a flattened nested stack, an app-built CfnStack) */
const childStackName = (parent: string, lid: string) => cfnPhysicalName(parent, lid, MAX_STACK_NAME);

/**
 * Types whose Cloud Control handler fails without a name where CloudFormation generates one: the bridge writes the
 * generated name (cfnPhysicalName) into the property when the template has none.
 */
const GENERATED_NAMES: Record<string, { property: string; attribute: string; max: number }> = {
  // Cloud Control's handler fails with InternalFailure ("this.text" is null) without a Name (docs/other-mappings.md)
  'AWS::Events::Rule': { property: 'Name', attribute: 'name', max: 64 },
};

/** context key fixing CfnParameter values at synth: `{ "<ParameterLogicalId>": value }` (no Terraform variable) */
export const PARAMETER_VALUES_CONTEXT = '@cdktn/bridge:parameterValues';

/** a synth-time value: `c` true when every input is known at synth */
type Const = { c: true; v: any } | { c: false };
/** a condition: a boolean decided at synth, or a carrier tree (constant sub-terms folded) evaluated by Terraform */
type Cond = { c: true; v: boolean } | { c: false; node: any };
const NO: Const = { c: false };

/** CFN custom resource types: AWS::CloudFormation::CustomResource and Custom::<name> → cfncompat_custom_resource */
export const isCustomType = (t: string) => t === 'AWS::CloudFormation::CustomResource' || t.startsWith('Custom::');

const KNOWN_RESOURCE_KEYS = new Set(['Type', 'Properties', 'DependsOn', 'DeletionPolicy', 'UpdateReplacePolicy', 'Metadata', 'Condition', 'CreationPolicy', 'UpdatePolicy']);
const PSEUDO_ATTR: Record<string, string> = {
  'AWS::AccountId': 'accountId', 'AWS::Region': 'region', 'AWS::Partition': 'partition', 'AWS::URLSuffix': 'urlSuffix',
  'AWS::StackName': 'stackName', 'AWS::StackId': 'stackId', 'AWS::NotificationARNs': 'notificationArns',
};
const SSM_PARAM = /^AWS::SSM::Parameter::Value<(.+)>$/;
/** a list-typed parameter (CommaDelimitedList, List<Number>, List<AWS::EC2::Subnet::Id>, ...): Ref gives a list; for an SSM type, test its inner type */
const isListParam = (type: any) => type === 'CommaDelimitedList' || (typeof type === 'string' && /^List<.+>$/.test(type));
/** a list parameter's value as CloudFormation delivers it: the text "a,b" split; a list (pin) kept */
const asParamList = (type: any, v: any) => (isListParam(type) && typeof v === 'string' ? v.split(',') : v);
const CFN_STACK = 'AWS::CloudFormation::Stack';
const ASG_TYPE = 'AWS::AutoScaling::AutoScalingGroup';
const SCHEDULED_ACTION = 'AWS::AutoScaling::ScheduledAction';
/** set while a replacement trigger renders (StackBridge.triggerValue): references render as identities (identityToken) */
let identityRefs = false;
/** the types DeletionPolicy Snapshot applies to (CloudFormation "DeletionPolicy attribute") */
const SNAPSHOT_TYPES = new Set(['AWS::DocDB::DBCluster', 'AWS::EC2::Volume', 'AWS::ElastiCache::CacheCluster', 'AWS::ElastiCache::ReplicationGroup',
  'AWS::Neptune::DBCluster', 'AWS::RDS::DBCluster', 'AWS::RDS::DBInstance', 'AWS::Redshift::Cluster']);
/** pseudo parameters whose value differs in a nested stack */
const STACK_OWN_PSEUDO = new Set(['AWS::StackName', 'AWS::StackId', 'AWS::NotificationARNs']);
const TF_MARKER = /\$\{TfToken\[[^\]]+\]\}/;
/**
 * Keys an aws-cdk L2 writes into a property the L1 types as JSON, in another case than the CloudFormation schema.
 * `ec2.FlowLog` writes DestinationOptions as `fileFormat`/`perHourPartition`/`hiveCompatiblePartitions`; the schema
 * says FileFormat/HiveCompatiblePartitions/PerHourPartition, and aws-cdk's own integ snapshot of that template deploys.
 */
const CFN_KEY_ALIASES: Record<string, Record<string, Record<string, string>>> = {
  'AWS::EC2::FlowLog': { DestinationOptions: { fileFormat: 'FileFormat', perHourPartition: 'PerHourPartition', hiveCompatiblePartitions: 'HiveCompatiblePartitions' } },
};
/** aws-cdk core's marker for a token object key (resolve with allowIntrinsicKeys): `$IntrinsicKey$N: [key, value]` */
const INTRINSIC_KEY = '$IntrinsicKey$';
/** CfnJson's custom resource (CfnUtilsResourceType.CFN_JSON); its handler only parses Value (folded, cfnJsonValue) */
const CFN_JSON = 'Custom::AWSCDKCfnJson';
/** the construct id of the provider behind CfnJson (CfnUtilsProvider), used by nothing else on this backend */
const CFN_UTILS_PROVIDER = 'AWSCDKCfnUtilsProviderCustomResourceProvider';
/** below an L1's own tags (50) and aspect tags (100): a tag manager only replaces a key at the same or a higher priority */
const STACK_TAG_PRIORITY = 0;

/** a composite handle for a decomposed resource (IAM::Policy etc.): one for_each Cc per target type */
export interface Decomposed { readonly cfnType: string; readonly children: Record<string, TerraformResource> }

export class StackBridge {
  public readonly report: BridgeReport = { mapping: {}, outputs: [], parameters: {}, losses: [], warnings: [], ms: {}, assets: [] };
  private readonly cc = new Map<cdk.CfnElement, TerraformResource | Decomposed>();
  private readonly l1ByLid = new Map<string, cdk.CfnElement>();
  private readonly params = new Map<string, any>();
  /** top-level parameters rendered as Terraform variables (a Rules assertion becomes their validation) */
  private readonly vars = new Map<string, TerraformVariable>();
  private readonly cf = new CfncompatProviderFunctions('cfncompat');
  private pseudo?: DataCfncompatPseudoParameters;
  private readonly azs = new Map<string, DataCfncompatAvailabilityZones>();
  private materialized = false;
  private readonly pendingDeps: Array<{ lid: string; made: TerraformResource[] | (() => TerraformResource[]); deps: string[]; where: string }> = [];
  private tf?: TerraformStack;
  /** constructs the bridge created under aws-cdk constructs (Cc under L1s, Tf under outputs/parameters) */
  private readonly attached: IConstruct[] = [];
  private readonly condDefs = new Map<string, any>();
  private readonly conds = new Map<string, Cond | 'evaluating'>();
  private readonly condLocals = new Map<string, TerraformLocal>();
  private readonly mapDefs = new Map<string, any>();
  private readonly mapLocals = new Map<string, TerraformLocal>();
  /** parameters fixed at synth by PARAMETER_VALUES_CONTEXT */
  private readonly pinned = new Map<string, any>();
  /** logical id of a resource or output → the condition that is false at synth */
  private readonly absent = new Map<string, string>();
  /** lid → item of a CfnJson or of its provider's resources, not emitted (foldCfnJson); known from collect() on */
  private readonly folded = new Map<string, { def: any }>();
  private items: Array<{ el: cdk.CfnElement; section: string; lid: string; def: any }> = [];

  // ---- nested stacks (flattened into the root's TerraformStack, docs/nested-stacks.md)
  /** the bridge of the parent stack, for a NestedStack; undefined for a top-level stack */
  public readonly parentBridge?: StackBridge;
  /** bridges of the NestedStacks directly inside this stack, in bind order */
  public readonly children: StackBridge[] = [];
  /** Terraform name prefix: '' for a top-level stack, `<Names.uniqueId(nested)>_` for a nested one */
  public readonly prefix: string;
  /** AWS::CloudFormation::Stack logical id (in this stack) → the nested stack's bridge */
  private readonly nestedByLid = new Map<string, StackBridge>();
  /** the nested stack's AWS::CloudFormation::Stack resource definition in the parent (set by the parent's collect) */
  private nestedDef?: { lid: string; def: any };
  /** the CfnStack is removed by a false Condition (or an ancestor's is): nothing of this stack is emitted */
  private skipped = false;
  private readonly paramMemo = new Map<string, Const | 'evaluating'>();
  /** nested SSM-typed parameters → their data source value (nestedSsmValue) */
  private readonly ssmValues = new Map<string, any>();
  /** root only: `<value type>|<constant name>` → the data source a nested SSM-typed parameter reads */
  private readonly ssmHoisted = new Map<string, { address: string; value: any }>();
  private readonly outputMemo = new Set<string>();
  /** nested outputs whose Condition is deploy-time: fine unread, a synth error when read (nestedOutputDef) */
  private readonly deployCondOutputs = new Set<string>();

  // ---- UpdatePolicy (applyPolicies)
  /** Auto Scaling groups of this stack with their resource, policy plan and the scheduled actions already reported */
  private readonly asgs = new Map<string, { res: TerraformResource; plan: PolicyPlan; reported: Set<string> }>();
  /** cfncompat_autoscaling_update_policy per group lid, with the logical ids it depends on (dependents wait for the roll) */
  private readonly rolls = new Map<string, { res: TerraformResource; inputs: Set<string> }>();
  /** scheduled actions in other top-level stacks that target a group of this stack: group lid → labels */
  private readonly foreignActions = new Map<string, string[]>();

  // ---- signals (prepareSignals, signals.ts)
  /** CreationPolicy.ResourceSignal on an instance or group: its handle and wait, and the logical ids the wait depends on */
  private readonly signalWaits = new Map<string, { handle: CfncompatWaitConditionHandle; res: CfncompatWaitCondition; inputs: Set<string> }>();
  /** WaitConditionHandle / WaitCondition resources (and the implicit handle of a WaitCondition with a CreationPolicy), by logical id */
  private readonly waitHandles = new Map<string, CfncompatWaitConditionHandle>();
  private readonly waitConditions = new Map<string, CfncompatWaitCondition>();
  /** logical id whose AWS::CloudFormation::Init metadata is inlined → the resources whose user data holds it */
  private readonly inlinedInit = new Map<string, string[]>();
  /** the cfncompat version this (top-level) stack pins for a policy or signal resource, when above the default */
  private cfncompatPin?: string;

  // ---- cross-stack references (crossstack.ts)
  private outIndex?: OutputEntry[];
  /** the root's materialize has begun: its Stage is prepared, so its outputs (aws-cdk's Exports too) are final */
  private materializeStarted = false;
  /** names of this (top-level) stack's remote states, for de-duplication */
  private readonly remoteStateNames = new Set<string>();
  /** producer's bridge → its terraform_remote_state in this (top-level) stack's module */
  private readonly remoteStates = new Map<StackBridge, TerraformRemoteState>();
  /** producers this (top-level) stack reads from, for the dependency check before HostedSynthesis */
  public readonly producers = new Set<StackBridge>();

  constructor(
    public readonly synthesizer: CdktnStackSynthesizer,
    public readonly cdkStack: cdk.Stack,
    private readonly createTf: () => TerraformStack,
    private readonly opts: { region: string; concreteRegion?: string; retainPolicy: RetainPolicy },
    parentBridge?: StackBridge,
  ) {
    bridges.set(cdkStack, this);
    this.parentBridge = parentBridge;
    // Names.uniqueId is unique per construct path; contrived logical ids can still clash (assertUniqueAddresses fails loudly)
    this.prefix = parentBridge ? `${cdk.Names.uniqueId(cdkStack)}_` : '';
    parentBridge?.children.push(this);
  }

  /** the top-level stack's bridge (this one for a top-level stack) */
  public get root(): StackBridge { return this.parentBridge ? this.parentBridge.root : this; }
  /** this bridge and every nested descendant, parents before children */
  public get group(): StackBridge[] { return [this, ...this.children.flatMap(c => c.group)]; }

  /** the hosted TerraformStack, a child of the aws-cdk Stack created on first use (never during plain construction); a nested stack renders into its root's */
  public get tfStack(): TerraformStack { return this.parentBridge ? this.parentBridge.tfStack : (this.tf ??= this.createTf()); }
  public get hasTfStack(): boolean { return this.parentBridge ? this.parentBridge.hasTfStack : this.tf !== undefined; }

  /** after HostedSynthesis: take the hosted stack and the bridge's constructs out of the aws-cdk tree (handles stay usable) */
  public detach() {
    for (const c of this.attached.splice(0)) { c.node.scope?.node.tryRemoveChild(c.node.id); }
    for (const child of this.children) { child.detach(); }
    if (this.tf) { this.cdkStack.node.tryRemoveChild(this.tf.node.id); }
  }

  /** the Terraform name of a CFN logical id in this stack (prefixed for a nested stack) */
  private tfName(lid: string): string { return this.prefix + tfName(lid); }

  /**
   * AWS::StackName: the top-level stack's name; for a nested stack `<parent's name>-<CfnStack logical id>`, which is
   * CloudFormation's nested-stack name without its random suffix (a stated divergence).
   */
  public get stackNameLiteral(): string {
    if (!this.parentBridge) { return this.cdkStack.stackName; }
    const lid = this.parentBridge.cdkStack.resolve((this.cdkStack.nestedStackResource as cdk.CfnResource).logicalId);
    return childStackName(this.parentBridge.stackNameLiteral, lid);
  }

  private own<T extends IConstruct>(c: T): T { this.attached.push(c); return c; }

  /** the provider region of this stack */
  public get region(): string { return this.opts.region; }
  public get concreteRegion(): string | undefined { return this.opts.concreteRegion; }

  // ---------------------------------------------------------------- public handles

  /** typed Cc handle for an L1; created props-less on first request, hydrated at synth */
  public resourceFor(l1: cdk.CfnResource): TerraformResource | Decomposed {
    const have = this.cc.get(l1);
    if (have) { return have; }
    void this.tfStack; // TerraformStack.of(l1) resolves through the host: the stack must exist first
    if (isCustomType(l1.cfnResourceType)) {
      // service_token is required by the binding: filled from the fragment at synth (customResource)
      const cr = this.own(new CfncompatCustomResource(l1, 'Cc', { serviceToken: '' }));
      cr.overrideLogicalId(this.tfName(this.cdkStack.resolve(l1.logicalId)));
      this.cc.set(l1, cr);
      return cr;
    }
    const e = entryOf(l1.cfnResourceType);
    if (e.state !== 'generated') {
      if (!this.materialized) { throw new Error(`[cdktn-bridge] resourceFor(${l1.node.path}): ${l1.cfnResourceType} is decomposed; its handle exists only after synth`); }
      throw new Error(`[cdktn-bridge] resourceFor(${l1.node.path}): decomposed resource did not synthesize`);
    }
    const K = ccClass(e);
    const res: TerraformResource = this.own(new K(l1, 'Cc', {}));
    // address = CFN logical id; set again at synth from the final fragment (lazy logical ids: references
    // taken before the final override still follow it)
    res.overrideLogicalId(this.tfName(this.cdkStack.resolve(l1.logicalId)));
    this.cc.set(l1, res);
    return res;
  }

  // ---------------------------------------------------------------- materialize

  /**
   * A top-level stack and its nested stacks, in phases over the whole group (parents before children), so that a
   * nested parameter can read its parent's expression and a parent can read a nested output whatever their order.
   * A single stack runs the same steps in the same order as before nested stacks existed.
   */
  public materialize() {
    if (this.parentBridge) { throw new Error(`[cdktn-bridge] ${this.cdkStack.node.path} is a nested stack: its root materializes it`); }
    this.materializeStarted = true;
    const group = this.group;
    for (const b of group) { b.collect(); }
    for (const b of group) { b.defineParameters(); }
    for (const b of group) { b.decidePresence(); }
    this.attachManagedPolicies();
    for (const b of group) { if (!b.skipped) { b.rules(); } }
    for (const b of group) { if (!b.skipped) { b.prepareSignals(); } }
    for (const b of group) { if (!b.skipped) { b.materializeResources(); } }
    for (const b of group) { if (!b.skipped) { b.resolveDependsOn(); } }
    for (const b of group) { if (!b.skipped) { b.waitForRolls(); b.waitForSignals(); } }
    for (const it of this.items.filter(i => i.section === 'Outputs' && !this.absent.has(i.lid))) { this.output(it.el, it.lid, it.def); }
    // an Export in a nested stack (CloudFormation allows it): an output of the root module, so other stacks can read it
    for (const b of group.slice(1)) {
      if (b.skipped) { continue; }
      for (const it of b.items.filter(i => i.section === 'Outputs' && i.def.Export !== undefined && !b.absent.has(i.lid))) { b.output(it.el, it.lid, it.def); }
    }
    for (const b of group) { b.materialized = true; }
    if (group.length > 1) { assertUniqueAddresses(this.tfStack); }
  }

  private collect() {
    const stack = this.cdkStack;
    const missing = cdk.SynthesisBackendSupportBeta1.missingContext(stack);
    if (missing.length) {
      throw new Error(`[cdktn-bridge] ${stack.node.path} has unresolved context lookups (the CDK CLI would fill them): ${missing.map(m => m.key).join(', ')}`);
    }
    if (stack.templateOptions.transforms?.length) { throw new Error(`[cdktn-bridge] template transforms ${stack.templateOptions.transforms} are not supported`); }
    if (stack.templateOptions.description) { this.report.losses.push(`template Description "${stack.templateOptions.description}" dropped`); }
    void this.tfStack; // elements below are created under the L1s and find their stack through the host

    const items = this.items;
    const tags = this.resourceStackTags();
    for (const el of stack.node.findAll()) {
      if (!cdk.CfnElement.isCfnElement(el) || cdk.Stack.of(el) !== stack) { continue; }
      const frag = this.withStackTags(el as cdk.CfnElement, tags, () => stack.resolve(cdk.SynthesisBackendSupportBeta1.templateFragment(el as cdk.CfnElement)));
      for (const [section, body] of Object.entries<any>(frag)) {
        for (const [lid, def] of Object.entries<any>(body)) {
          items.push({ el: el as cdk.CfnElement, section, lid, def });
          this.l1ByLid.set(lid, el as cdk.CfnElement);
        }
      }
    }
    // the final fragments must hold only carriers: any raw intrinsic is a hard error (C8)
    for (const it of items) {
      if (it.section === 'Rules' && it.def.Assertions !== undefined) { it.def = { ...it.def, Assertions: uncapitalizedCarriers(it.def.Assertions) }; }
      it.def = overriddenCarriers(lowerRawSub(it.section === 'Resources' ? uncapitalizedPolicies(it.def) : it.def, `${it.section}.${it.lid}`, this.report.warnings));
      assertNoRawIntrinsic(it.def, `${it.section}.${it.lid}`);
    }

    for (const it of items) {
      if (it.section === 'Resources' && (it.def.Type === CFN_JSON || it.el.node.scopes.some(s => s.node.id === CFN_UTILS_PROVIDER && s.node.scope === stack))) { this.folded.set(it.lid, it); }
      if (it.section === 'Conditions') { this.condDefs.set(it.lid, it.def); }
      if (it.section === 'Mappings') { this.mapDefs.set(it.lid, it.def); }
      // a NestedStack's AWS::CloudFormation::Stack: flattened (a CfnStack the app builds itself stays a resource)
      const child = it.section === 'Resources' && it.def.Type === CFN_STACK ? this.children.find(c => c.cdkStack.nestedStackResource === it.el) : undefined;
      if (child) {
        this.nestedByLid.set(it.lid, child);
        child.nestedDef = { lid: it.lid, def: it.def };
      }
    }
  }

  private defineParameters() {
    for (const it of this.items.filter(i => i.section === 'Parameters')) {
      if (this.parentBridge) { this.nestedParameter(it.lid, it.def); } else { this.parameter(it.lid, it.def); }
    }
  }

  // a resource/output Condition decides presence at synth (deploy-time inputs: error); then every Fn::If and
  // Fn::FindInMap whose inputs are known at synth is folded, so only deploy-time ones reach rendering
  private decidePresence() {
    const p = this.parentBridge;
    if (p && !this.nestedDef) { throw new Error(`[cdktn-bridge] nested stack ${this.cdkStack.node.path}: no AWS::CloudFormation::Stack for it in ${p.cdkStack.node.path}`); }
    if (p && (p.skipped || p.absent.has(this.nestedDef!.lid))) {
      this.skipped = true;
      this.report.warnings.push(`nested stack not emitted: its AWS::CloudFormation::Stack is removed by a Condition that is false at synth`);
      return;
    }
    for (const it of this.items) {
      if ((it.section !== 'Resources' && it.section !== 'Outputs') || it.def.Type === 'AWS::CDK::Metadata') { continue; }
      // a nested output is never emitted: a deploy-time Condition on it only matters to a reader (nestedOutputDef)
      if (p && it.section === 'Outputs' && it.def.Condition !== undefined) {
        const c = this.condition(it.def.Condition);
        if (c.c && !c.v) { this.absent.set(it.lid, it.def.Condition); continue; }
        if (!c.c) {
          if (it.def.Export !== undefined) { this.present('exported output', it.el.node.path, it.lid, it.def.Condition); } // throws: deploy-time
          this.deployCondOutputs.add(it.lid);
          this.report.losses.push(`Output ${it.lid} dropped: Condition ${it.def.Condition} depends on deploy-time values and nothing reads it (a flattened nested stack emits no outputs)`);
        }
        it.def = this.fold(it.def);
        continue;
      }
      if (it.def.Condition !== undefined && !this.present(it.section === 'Resources' ? 'resource' : 'output', it.el.node.path, it.lid, it.def.Condition)) {
        this.absent.set(it.lid, it.def.Condition);
        continue;
      }
      it.def = this.fold(it.def);
    }
  }

  /**
   * Template Rules (CfnRule): each assertion applies where its RuleCondition holds. One decided at synth fails the
   * synth when false (CloudFormation rejects the stack); a deploy-time one over top-level variables becomes a
   * validation of the first variable it reads, `!RuleCondition || Assert` (plan fails, as the deploy would).
   */
  private rules() {
    for (const it of this.items.filter(i => i.section === 'Rules')) {
      const where = `Rule ${it.lid} (${it.el.node.path})`;
      for (const k of Object.keys(it.def)) { if (k !== 'RuleCondition' && k !== 'Assertions') { throw new Error(`[cdktn-bridge] ${where}: unknown key ${k}`); } }
      const when: Cond = it.def.RuleCondition === undefined ? { c: true, v: true } : this.boolOf(this.fold(it.def.RuleCondition), `${where} RuleCondition`);
      if (when.c && !when.v) { continue; }
      (it.def.Assertions ?? []).forEach((a: any, i: number) => {
        const at = `${where} assertion ${i + 1}`;
        for (const k of Object.keys(a)) { if (k !== 'Assert' && k !== 'AssertDescription') { throw new Error(`[cdktn-bridge] ${at}: unknown key ${k}`); } }
        const message = typeof a.AssertDescription === 'string' ? a.AssertDescription : `${at} failed`;
        const ok = this.boolOf(this.fold(a.Assert), at);
        if (ok.c && ok.v) { return; }
        if (ok.c && when.c) { throw new Error(`[cdktn-bridge] ${at} is false at synth: ${message} (CloudFormation rejects the stack)`); }
        const fn = (name: string, args: any[]) => carrier({ t: 'fn', fn: name, args, kind: 'bool' });
        const notWhen = when.c ? undefined : fn('condition_not', [(when as any).node]);
        const node = ok.c ? notWhen : notWhen ? fn('condition_or', [[notWhen, (ok as any).node]]) : (ok as any).node;
        const inputs = [...new Set([...(ok.c ? [] : deployInputs((ok as any).node)), ...deployInputs(node)])]; // the Assert's own first
        const vars = inputs.map(x => /^parameter (.+)$/.exec(x)?.[1]).map(lid => (lid !== undefined ? this.vars.get(lid) : undefined));
        if (this.parentBridge || vars.some(v => v === undefined)) {
          this.report.losses.push(`${at} ("${message}") not mapped: it reads ${inputs.join(', ')}; only an assertion over top-level variables becomes a variable validation`);
          return;
        }
        vars[0]!.addValidation({ condition: this.val(node), errorMessage: cfnText(message) });
      });
    }
  }

  private materializeResources() {
    for (const it of this.items) {
      if (it.section === 'Parameters' || it.section === 'Outputs' || it.section === 'Conditions' || it.section === 'Mappings' || it.section === 'Rules') { continue; }
      if (it.section !== 'Resources') { throw new Error(`[cdktn-bridge] template section ${it.section} (${it.lid} at ${it.el.node.path}) is not supported`); }
      if (it.def.Type === 'AWS::CDK::Metadata') { this.report.losses.push(`AWS::CDK::Metadata ${it.lid} skipped`); continue; }
      if (this.absent.has(it.lid)) {
        if (this.cc.has(it.el)) { throw new Error(`[cdktn-bridge] ${it.el.node.path} (${it.lid}): Condition ${this.absent.get(it.lid)} is false at synth, but a Terraform handle was taken for it`); }
        this.report.mapping[it.lid] = { type: it.def.Type, tf: [], path: it.el.node.path };
        continue;
      }
      if (this.nestedByLid.has(it.lid)) { this.nestedStackResource(it.el, it.lid, it.def); continue; }
      if (it.def.Type === SCHEDULED_ACTION) { this.scheduledActionTargets(it); }
      this.resource(it.el as cdk.CfnResource, it.lid, it.def);
    }
  }

  private resolveDependsOn() {
    for (const { lid, made, deps, where } of this.pendingDeps) {
      // a resource that a false Condition removed has nothing to wait for
      for (const d of deps.filter(x => this.absent.has(x))) { this.report.warnings.push(`${where}: DependsOn ${d} dropped (Condition ${this.absent.get(d)} is false at synth)`); }
      const targets = deps.filter(d => !this.absent.has(d)).flatMap(d => this.addressesOf(d, where, lid));
      if (!targets.length) { continue; } // e.g. only removed or empty nested stacks: no `depends_on: []`
      for (const r of typeof made === 'function' ? made() : made) { r.dependsOn = [...(r.dependsOn ?? []), ...targets.map(d => dependable(d))]; }
    }
  }

  // ---------------------------------------------------------------- nested stacks (flattened)

  /**
   * A NestedStack's AWS::CloudFormation::Stack: not emitted. Its Parameters are read by the child (nestedParamValue),
   * its DependsOn applies to every resource of the child, its DeletionPolicy is inherited by them (UpdateReplacePolicy
   * governs only the stack resource, which does not exist: a loss).
   */
  private nestedStackResource(el: cdk.CfnElement, lid: string, def: any) {
    const child = this.nestedByLid.get(lid)!;
    const where = `${el.node.path} (${lid})`;
    for (const k of Object.keys(def)) { if (!KNOWN_RESOURCE_KEYS.has(k)) { throw new Error(`[cdktn-bridge] ${where}: unknown resource key ${k}`); } }
    for (const k of ['CreationPolicy', 'UpdatePolicy']) { if (def[k] !== undefined) { throw new Error(`[cdktn-bridge] ${where}: ${k} is not supported`); } }
    for (const k of Object.keys(def.Properties ?? {})) {
      if (k === 'Parameters' || k === 'Tags' || def.Properties[k] === undefined) { continue; } // read by the child (TemplateURL: no template)
      if (k === 'NotificationARNs' && isLiteralList(def.Properties[k])) { continue; } // the child's AWS::NotificationARNs
      if (k === 'TimeoutInMinutes' || k === 'NotificationARNs') { this.report.losses.push(`${lid} ${k}=${JSON.stringify(def.Properties[k])} of the flattened nested stack dropped`); continue; }
      throw new Error(`[cdktn-bridge] ${where}: nested stack property ${k} is not supported`);
    }
    for (const k of Object.keys(def.Metadata ?? {})) { if (k !== 'aws:cdk:path') { this.report.losses.push(`${lid} Metadata.${k} dropped`); } }
    if (def.UpdateReplacePolicy !== undefined && def.UpdateReplacePolicy !== 'Delete') {
      this.report.losses.push(`${lid} UpdateReplacePolicy=${def.UpdateReplacePolicy} of the flattened nested stack dropped (it governs the stack resource, not its resources)`);
    }
    if (def.DependsOn?.length) { this.pendingDeps.push({ lid, made: () => child.allResources(), deps: def.DependsOn, where }); }
    this.report.mapping[lid] = { type: def.Type, tf: [], path: el.node.path };
    (this.report.nestedStacks ??= {})[lid] = { path: child.cdkStack.node.path, prefix: child.prefix, stackName: child.stackNameLiteral };
  }

  /** every Terraform resource of this (nested) stack and its nested stacks: the target of a DependsOn on its CfnStack */
  private allResources(): TerraformResource[] {
    if (this.skipped) { return []; }
    const own = [...this.cc.values()].flatMap(h => (h instanceof TerraformResource ? [h] : Object.values((h as Decomposed).children)));
    const signals = [...this.signalWaits.values()].flatMap(w => [w.handle, w.res]);
    return [...own, ...signals, ...this.children.flatMap(c => c.allResources())];
  }

  /** a policy other than Delete on the CfnStack of this stack or of an ancestor (the nearest wins) */
  private inheritedPolicy(p: string): string | undefined {
    if (!this.parentBridge) { return undefined; }
    const v = this.nestedDef?.def[p];
    return v !== undefined && v !== 'Delete' ? v : this.parentBridge.inheritedPolicy(p);
  }

  /** a nested stack's parameter: no variable; its value is the parent's expression, or its Default when not passed */
  private nestedParameter(lid: string, def: any) {
    for (const k of Object.keys(def)) {
      if (!['Type', 'Default', 'Description', 'NoEcho'].includes(k)) { this.report.losses.push(`Parameter ${lid}.${k}=${JSON.stringify(def[k])} not mapped`); }
    }
    const pins = this.cdkStack.node.tryGetContext(PARAMETER_VALUES_CONTEXT);
    if (pins && typeof pins === 'object' && Object.prototype.hasOwnProperty.call(pins, lid)) {
      this.report.warnings.push(`context ${PARAMETER_VALUES_CONTEXT} pin for ${lid} ignored here: a nested stack's parameter takes its parent's value`);
    }
    const passed = this.passedValue(lid);
    if (passed === undefined && def.Default === undefined) { throw new Error(`[cdktn-bridge] nested stack ${this.cdkStack.node.path}: parameter ${lid} has no value from the parent and no Default (CloudFormation fails the deployment)`); }
    if (SSM_PARAM.test(def.Type)) { void this.nestedSsmValue(lid); return; }
    this.report.parameters[lid] = passed !== undefined ? `the parent's value (flattened)` : `its Default ${JSON.stringify(def.Default)} (not passed by the parent)`;
  }

  /**
   * A nested SSM-typed parameter: the parent's value (or the Default) is the SSM name, read by one data source in the
   * flattened module; parameters naming the same constant name and type share it (first one's address).
   */
  private nestedSsmValue(lid: string): any {
    const hit = this.ssmValues.get(lid);
    if (hit !== undefined) { return hit; }
    const def = this.paramDef(lid);
    const valueType = SSM_PARAM.exec(def.Type)![1];
    const passed = this.passedValue(lid);
    const p = this.parentBridge!;
    const c = passed === undefined ? { c: true, v: def.Default } as Const : p.constOf(p.fold(passed));
    const key = c.c ? `${valueType}|${c.v}` : undefined;
    const shared = key !== undefined ? this.root.ssmHoisted.get(key) : undefined;
    const address = shared?.address ?? this.tfName(lid);
    const value = shared?.value ?? this.ssmData(this.l1ByLid.get(lid)!, address, valueType, c.c ? String(c.v) : p.str(p.fold(passed)));
    if (key !== undefined && !shared) { this.root.ssmHoisted.set(key, { address, value }); }
    this.ssmValues.set(lid, value);
    this.report.parameters[lid] = `data.cfncompat_ssm_parameter_${isListParam(valueType) ? 'list_' : ''}value.${address} (${def.Type}, name ${c.c ? JSON.stringify(c.v) : `the parent's value`})${shared ? ', shared' : ''}`;
    return value;
  }

  /** the raw value the parent passes for a parameter (CfnStack Parameters), in the parent's frame */
  private passedValue(lid: string): any {
    const ps = this.nestedDef?.def.Properties?.Parameters;
    return ps && typeof ps === 'object' && Object.prototype.hasOwnProperty.call(ps, lid) ? ps[lid] : undefined;
  }

  private paramDef(lid: string): any {
    const it = this.items.find(i => i.section === 'Parameters' && i.lid === lid);
    if (!it) { throw new Error(`[cdktn-bridge] Ref to parameter ${lid}, which ${this.cdkStack.node.path} does not declare`); }
    return it.def;
  }

  /** a nested parameter's Default as CloudFormation delivers it (a list type splits the text) */
  private paramDefault(def: any): any { return asParamList(def.Type, def.Default); }

  /** the value of a parameter of this stack as a cdktn value */
  private paramValue(lid: string): any {
    if (!this.parentBridge) {
      if (!this.params.has(lid)) { throw new Error(`[cdktn-bridge] Ref to parameter ${lid} before it was materialized`); }
      return this.params.get(lid);
    }
    if (SSM_PARAM.test(this.paramDef(lid).Type)) { return this.nestedSsmValue(lid); }
    const c = this.paramConst(lid);
    if (c.c) { return c.v; }
    const p = this.parentBridge;
    const v = p.val(p.fold(this.passedValue(lid)));
    const def = this.paramDef(lid);
    // CloudFormation passes text: a list-typed parameter splits it
    return isListParam(def.Type) && typeof v === 'string' ? Fn.split(',', v) : v;
  }

  /** a parameter known at synth: a pin (top-level stack), or a nested parameter whose parent value is known (or its Default) */
  private paramConst(lid: string): Const {
    if (!this.parentBridge) { return this.pinned.has(lid) ? { c: true, v: this.pinned.get(lid) } : NO; }
    if (SSM_PARAM.test(this.paramDef(lid).Type)) { return NO; } // read at plan (nestedSsmValue)
    const hit = this.paramMemo.get(lid);
    if (hit === 'evaluating') { throw new Error(`[cdktn-bridge] nested stack ${this.cdkStack.node.path}: parameter ${lid} depends on itself`); }
    if (hit) { return hit; }
    this.paramMemo.set(lid, 'evaluating');
    const def = this.paramDef(lid);
    const passed = this.passedValue(lid);
    let c: Const;
    if (passed === undefined) {
      c = { c: true, v: this.paramDefault(def) };
    } else {
      const p = this.parentBridge;
      c = p.constOf(p.fold(passed));
      if (c.c) { c = { c: true, v: asParamList(def.Type, c.v) }; }
    }
    this.paramMemo.set(lid, c);
    return c;
  }

  private nestedOutputDef(name: string, where: string): any {
    const it = this.items.find(i => i.section === 'Outputs' && i.lid === name);
    if (!it) { throw new Error(`[cdktn-bridge] ${where}: nested stack ${this.cdkStack.node.path} has no output ${name}`); }
    if (this.absent.has(name)) { throw new Error(`[cdktn-bridge] ${where}: output ${name} of ${this.cdkStack.node.path} is removed by Condition ${this.absent.get(name)} (CloudFormation rejects the reference too)`); }
    if (this.deployCondOutputs.has(name)) { this.present('output', `${this.cdkStack.node.path} read by ${where}`, name, it.def.Condition); } // throws: deploy-time
    for (const k of Object.keys(it.def)) {
      if (k !== 'Value' && k !== 'Description' && k !== 'Condition' && k !== 'Export') { throw new Error(`[cdktn-bridge] Output ${name}: unknown key ${k}`); }
    }
    return it.def;
  }

  /** `GetAtt <CfnStack>.Outputs.X` in the parent: the child's output expression, rendered by the child */
  private nestedOutputValue(name: string, where: string): any {
    if (this.outputMemo.has(name)) { throw new Error(`[cdktn-bridge] ${where}: output ${name} of ${this.cdkStack.node.path} depends on itself`); }
    this.outputMemo.add(name);
    try {
      const def = this.nestedOutputDef(name, where);
      const c = this.constOf(this.fold(def.Value));
      return c.c ? c.v : this.val(this.fold(def.Value));
    } finally { this.outputMemo.delete(name); }
  }

  private nestedOutputConst(name: string): Const {
    const it = this.items.find(i => i.section === 'Outputs' && i.lid === name);
    if (!it || this.absent.has(name) || this.deployCondOutputs.has(name) || this.outputMemo.has(name)) { return NO; }
    this.outputMemo.add(name);
    try { return this.constOf(this.fold(it.def.Value)); } finally { this.outputMemo.delete(name); }
  }

  // ---------------------------------------------------------------- conditions and mappings (synth-time part)

  /** a resource/output Condition: its value at synth, or an error naming its deploy-time inputs */
  private present(kind: string, path: string, lid: string, name: string): boolean {
    const c = this.condition(name);
    if (c.c) { return c.v; }
    throw new Error(`[cdktn-bridge] ${path} (${lid}): ${kind} Condition ${name} depends on deploy-time values (${this.deployInputsOf(c.node).join(', ')}). `
      + `Terraform has no conditional ${kind} without count/for_each, which the bridge does not use. Fix the input at synth with context `
      + `"${PARAMETER_VALUES_CONTEXT}": {"<ParameterLogicalId>": <value>} (parameters${this.parentBridge ? ' of the top-level stack: a nested parameter takes the value its parent passes' : ''}), or give the stack a concrete env (pseudo parameters)`);
  }

  /** the deploy-time inputs of a condition; a nested parameter is traced to the top-level inputs that feed it */
  private deployInputsOf(node: any): string[] {
    const own = deployInputs(node);
    if (!this.parentBridge) { return own; }
    return [...new Set(own.flatMap(i => {
      const m = /^parameter (.+)$/.exec(i);
      const passed = m ? this.passedValue(m[1]) : undefined;
      return passed === undefined ? [i] : this.parentBridge!.deployInputsOf(this.parentBridge!.fold(passed)).map(x => `${x} (via nested parameter ${m![1]})`);
    }))];
  }

  /** a named condition, folded: constant at synth, or the expression that stays (memoized; cycles are errors) */
  private condition(name: string): Cond {
    const hit = this.conds.get(name);
    if (hit === 'evaluating') { throw new Error(`[cdktn-bridge] Condition ${name} refers to itself`); }
    if (hit) { return hit; }
    if (!this.condDefs.has(name)) { throw new Error(`[cdktn-bridge] Condition ${name} is not defined in ${this.cdkStack.node.path}`); }
    this.conds.set(name, 'evaluating');
    const c = this.boolOf(this.condDefs.get(name), `Condition ${name}`);
    this.conds.set(name, c);
    (this.report.conditions ??= {})[name] = c.c ? String(c.v) : `deploy-time (local.${this.prefix}condition_${name})`;
    return c;
  }

  private boolOf(v: any, at: string): Cond {
    if (typeof v === 'boolean') { return { c: true, v }; }
    const n = isCarrier(v) ? (v[CARRIER] as any) : undefined;
    if (n?.t === 'cond') { const c = this.condition(n.lid); return c.c ? c : { c: false, node: v }; }
    if (n?.t !== 'fn' || !n.fn.startsWith('condition_')) { throw new Error(`[cdktn-bridge] ${at}: ${JSON.stringify(v).slice(0, 200)} is not a condition function`); }
    const expr = (args: any[]): Cond => ({ c: false, node: carrier({ ...n, args }) });
    switch (n.fn) {
      case 'condition_equals': case 'condition_contains': {
        const args = n.args.map((x: any) => this.fold(x));
        const [a, b] = args.map((x: any) => this.constOf(x));
        if (!a.c || !b.c) { return expr(args); }
        return { c: true, v: n.fn === 'condition_equals' ? cfnEquals(a.v, b.v) : Array.isArray(a.v) && a.v.some((x: any) => cfnEquals(x, b.v)) };
      }
      case 'condition_not': {
        const c = this.boolOf(n.args[0], at);
        return c.c ? { c: true, v: !c.v } : expr([c.node]);
      }
      case 'condition_and': case 'condition_or': {
        if (!Array.isArray(n.args[0])) { throw new Error(`[cdktn-bridge] ${at}: ${n.fn} over a list token`); }
        const and = n.fn === 'condition_and';
        const cs = n.args[0].map((x: any) => this.boolOf(x, at));
        // And with one false / Or with one true is decided whatever the deploy-time terms evaluate to
        if (cs.some((c: Cond) => c.c && c.v !== and)) { return { c: true, v: !and }; }
        if (cs.every((c: Cond) => c.c)) { return { c: true, v: and }; }
        return expr([cs.map((c: Cond) => (c.c ? c.v : c.node))]);
      }
    }
    throw new Error(`[cdktn-bridge] ${at}: ${n.fn} is not supported in a condition`);
  }

  /** the value of a (folded) CFN value when every input is known at synth */
  private constOf(v: any): Const {
    if (v === null || typeof v === 'number' || typeof v === 'boolean') { return { c: true, v }; }
    if (typeof v === 'string') { return TF_MARKER.test(v) ? NO : { c: true, v }; }
    if (Array.isArray(v)) { const xs = v.map(x => this.constOf(x)); return xs.every(x => x.c) ? { c: true, v: xs.map(x => (x as any).v).filter(x => x !== undefined) } : NO; }
    if (!isCarrier(v)) {
      if (v && typeof v === 'object') { const xs = Object.entries(v).map(([k, x]) => [k, this.constOf(x)] as const); return xs.every(([, x]) => x.c) ? { c: true, v: Object.fromEntries(xs.map(([k, x]) => [k, (x as any).v])) } : NO; }
      return NO;
    }
    const n = v[CARRIER] as any;
    const all = (xs: any[]) => { const cs = xs.map(x => this.constOf(x)); return cs.every(c => c.c) ? cs.map(c => (c as any).v) : undefined; };
    switch (n.t) {
      case 'null': return { c: true, v: undefined };
      case 'pseudo': return this.pseudoConst(n.name);
      case 'param': return this.paramConst(n.lid);
      case 'ref': return n.type === CFN_STACK && n.attr.startsWith('Outputs.') && this.nestedByLid.has(n.lid) && !this.absent.has(n.lid)
        ? this.nestedByLid.get(n.lid)!.nestedOutputConst(n.attr.slice('Outputs.'.length)) : NO;
      case 'concat': { const p = all(n.parts); return p ? { c: true, v: p.join('') } : NO; }
      case 'join': {
        // a list token known at synth (a pinned list parameter) joins like a literal list
        const whole = Array.isArray(n.values) ? undefined : this.constOf(n.values);
        const d = this.constOf(n.delim); const xs = Array.isArray(n.values) ? all(n.values) : whole?.c && Array.isArray(whole.v) ? whole.v : undefined;
        return d.c && xs ? { c: true, v: xs.filter(x => x !== undefined).join(d.v) } : NO;
      }
      case 'import': {
        // an external export valued by context is a synth-time constant (an in-app producer's output is deploy-time)
        const nm = this.nameConst(n.name);
        if (!nm.c || typeof nm.v !== 'string' || this.findExport(nm.v)) { return NO; }
        const pin = this.importPin(nm.v);
        return pin === undefined ? NO : { c: true, v: pin };
      }
      case 'fn': {
        const a = all(n.args);
        if (!a) { return NO; }
        if (n.fn === 'select' && Array.isArray(a[1]) && Number(a[0]) < a[1].length) { return { c: true, v: a[1][Number(a[0])] }; }
        if (n.fn === 'split' && typeof a[1] === 'string') { return { c: true, v: a[1].split(a[0]) }; }
        return NO;
      }
    }
    return NO; // if/fim are folded before; refs, attributes, SSM, azs, toCdk values are deploy-time
  }

  /**
   * Pseudo parameters known at synth: the region of a stack whose concrete env region is the provider region, and
   * what follows from it (partition, URL suffix); a concrete account; the stack name (the bridge passes it literally).
   * In an env-agnostic stack the region and partition are deploy-time.
   */
  private pseudoConst(name: string): Const {
    const region = this.opts.concreteRegion !== undefined && this.opts.concreteRegion === this.opts.region ? this.opts.region : undefined;
    const fact = (f: string | undefined): Const => (f === undefined ? NO : { c: true, v: f });
    switch (name) {
      case 'AWS::Region': return fact(region);
      case 'AWS::Partition': return region ? fact(RegionInfo.get(region).partition) : NO;
      case 'AWS::URLSuffix': return region ? fact(RegionInfo.get(region).domainSuffix) : NO;
      case 'AWS::AccountId': return Token.isUnresolved(this.cdkStack.account) ? NO : fact(this.cdkStack.account);
      case 'AWS::StackName': return fact(this.stackNameLiteral);
    }
    return NO;
  }

  /** every Fn::If / Fn::FindInMap decidable at synth replaced by its result (NoValue stays the null carrier) */
  private fold(v: any): any {
    if (Array.isArray(v)) { return v.map(x => this.fold(x)); }
    if (isCarrier(v)) {
      const n = v[CARRIER] as any;
      if (n.t === 'if') {
        const c = this.condition(condName(n.cond));
        return c.c ? this.fold(c.v ? n.a : n.b) : carrier({ ...n, a: this.fold(n.a), b: this.fold(n.b) });
      }
      if (n.t === 'fim') { return this.foldFindInMap(n); }
      return { [CARRIER]: Object.fromEntries(Object.entries(n).map(([k, x]) => [k, this.fold(x)])) };
    }
    if (v && typeof v === 'object') { return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.fold(x)])); }
    return v;
  }

  private foldFindInMap(n: any): any {
    const m = this.mapDefs.get(n.map);
    if (!m) { throw new Error(`[cdktn-bridge] Fn::FindInMap: no mapping ${n.map} in ${this.cdkStack.node.path}`); }
    const k1 = this.fold(n.k1), k2 = this.fold(n.k2), def = n.hasDef ? this.fold(n.def) : undefined;
    const c1 = this.constOf(k1), c2 = this.constOf(k2);
    const own = (o: any, k: any) => o != null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, String(k));
    if (c1.c && !own(m, c1.v) && n.hasDef) { return def; }
    if (c1.c && c2.c) {
      if (own(m, c1.v) && own(m[c1.v], c2.v)) { return m[c1.v][c2.v]; }
      if (n.hasDef) { return def; }
      throw new Error(`[cdktn-bridge] Fn::FindInMap ${n.map}: no entry ${c1.v}/${c2.v} and no DefaultValue (CloudFormation would fail the deployment)`);
    }
    return carrier({ ...n, k1, k2, ...(n.hasDef ? { def } : {}) });
  }

  // ---------------------------------------------------------------- conditions and mappings (deploy-time part)

  /** a condition as a Terraform value: a boolean decided at synth, or `local.condition_<name>` */
  private condToken(cond: any): any {
    const name = condName(cond);
    const c = this.condition(name);
    if (c.c) { return c.v; }
    let l = this.condLocals.get(name);
    if (!l) {
      l = new TerraformLocal(this.tfStack, `${this.prefix}Condition_${name}`, this.val(c.node));
      l.overrideLogicalId(`${this.prefix}condition_${name}`);
      this.condLocals.set(name, l);
    }
    return l.asBoolean;
  }

  /** a mapping used with a deploy-time key: emitted once per stack as `local.mapping_<name>` (leaves as CFN delivers them: strings) */
  private mappingLocal(name: string): any {
    let l = this.mapLocals.get(name);
    if (!l) {
      const m = this.mapDefs.get(name);
      if (hasDynamic(m)) { throw new Error(`[cdktn-bridge] Mapping ${name}: a value is not a literal (CloudFormation allows none)`); }
      const text = (x: any): any => (Array.isArray(x) ? x.map(text) : x && typeof x === 'object'
        ? Object.fromEntries(Object.entries(x).map(([k, y]) => [cfnText(k), text(y)])) : cfnText(String(x)));
      l = new TerraformLocal(this.tfStack, `${this.prefix}Mapping_${name}`, text(m));
      l.overrideLogicalId(`${this.prefix}mapping_${name}`);
      this.mapLocals.set(name, l);
    }
    return l.expression;
  }

  private parameter(lid: string, def: any) {
    const m = SSM_PARAM.exec(def.Type);
    for (const k of Object.keys(def)) {
      if (!['Type', 'Default', 'Description', 'NoEcho'].includes(k)) { this.report.losses.push(`Parameter ${lid}.${k}=${JSON.stringify(def[k])} not mapped`); }
    }
    const pins = this.cdkStack.node.tryGetContext(PARAMETER_VALUES_CONTEXT);
    if (pins && typeof pins === 'object' && Object.prototype.hasOwnProperty.call(pins, lid)) {
      // the escape hatch for conditions on parameters: the value is a synth-time constant everywhere (no variable)
      // a list-typed parameter (SSM list types too) pinned as CFN text "a,b" is the list, as CloudFormation delivers it
      const pin = asParamList(m ? m[1] : def.Type, pins[lid]);
      this.pinned.set(lid, pin);
      this.params.set(lid, pin);
      this.report.parameters[lid] = `fixed at synth by context ${PARAMETER_VALUES_CONTEXT}: ${JSON.stringify(pin)}`;
      return;
    }
    if (m) {
      // the parameter's value in CloudFormation is the SSM name (Default unless the deploy passes one): a variable
      const name = this.own(new TerraformVariable(this.l1ByLid.get(lid)!, 'TfName', {
        type: 'string', default: def.Default, description: `SSM parameter name (${def.Type})${def.Description ? `: ${def.Description}` : ''}`,
      }));
      name.overrideLogicalId(tfName(lid));
      const d = this.ssmData(this.l1ByLid.get(lid)!, tfName(lid), m[1], name.stringValue);
      this.params.set(lid, d);
      this.report.parameters[lid] = `data.cfncompat_ssm_parameter_${isListParam(m[1]) ? 'list_' : ''}value.${tfName(lid)} (${def.Type}), name var.${tfName(lid)} (default ${JSON.stringify(def.Default ?? null)})`;
      return;
    }
    const type = def.Type === 'Number' ? 'number' : isListParam(def.Type) ? 'list(string)' : 'string';
    if (!['String', 'Number', 'CommaDelimitedList', 'List<Number>'].includes(def.Type)) { this.report.losses.push(`Parameter ${lid} type ${def.Type} rendered as ${type} without AWS-specific validation`); }
    // a list parameter's Default is CFN text "a,b"; the list(string) variable needs the list
    const dflt = asParamList(def.Type, def.Default);
    const v = this.own(new TerraformVariable(this.l1ByLid.get(lid)!, 'Tf', { type, default: dflt, description: def.Description, sensitive: def.NoEcho === true || def.NoEcho === 'true' }));
    v.overrideLogicalId(tfName(lid));
    this.vars.set(lid, v);
    this.params.set(lid, type === 'number' ? v.numberValue : type === 'list(string)' ? v.listValue : v.stringValue);
    this.report.parameters[lid] = `var.${tfName(lid)} (${def.Type})`;
  }

  /**
   * An SSM-typed parameter's value: CFN resolves it at deploy, cfncompat at plan/refresh (latest version each plan).
   * A list inner type (List<...>, CommaDelimitedList) reads a StringList: Ref gives its split, trimmed `values`.
   */
  private ssmData(scope: IConstruct, address: string, valueType: string, name: string): any {
    const D = isListParam(valueType) ? DataCfncompatSsmParameterListValue : DataCfncompatSsmParameterValue;
    const d = this.own(new D(scope, 'Tf', { name, valueType }));
    d.overrideLogicalId(address);
    return d instanceof DataCfncompatSsmParameterListValue ? d.values : d.value;
  }

  private resource(l1: cdk.CfnResource, lid: string, def: any) {
    const where = `${l1.node.path} (${lid})`;
    for (const k of Object.keys(def)) { if (!KNOWN_RESOURCE_KEYS.has(k)) { throw new Error(`[cdktn-bridge] ${where}: unknown resource key ${k}`); } }
    if (WAIT_CONDITION_TYPES[def.Type]) { this.waitConditionType(l1, lid, def, where); return; }
    if (this.folded.has(lid)) { this.foldCfnJson(l1, lid, def); return; }
    const plan = this.policyPlan(lid, def, where); // Condition: decided in materialize (true here)
    const e = isCustomType(def.Type) ? undefined : entryOf(def.Type);
    if (def.Type === CFN_STACK) {
      // not a NestedStack (those are flattened): the app's own template, deployed by CloudFormation through Cloud Control
      this.report.warnings.push(`${where}: AWS::CloudFormation::Stack with its own TemplateURL stays awscc_cloudformation_stack: CloudFormation is in the deploy path for this resource (it creates and updates the stack from the template)`);
    }
    const made: TerraformResource[] = [];
    /** bridge-owned companions (a replacement trigger): in the mapping, without the resource's policies */
    const extra: TerraformResource[] = [];
    if (!e) {
      made.push(this.customResource(l1, lid, def.Type, def.Properties ?? {}, where));
    } else if (e.state === 'generated') {
      const res = this.resourceFor(l1) as TerraformResource;
      res.overrideLogicalId(this.tfName(lid));
      this.hydrate(res, this.readBackForms(def.Type, this.cfnKeyAliases(def.Type, lid, def.Properties ?? {})), where);
      extra.push(...this.applyPolicies(l1, res, lid, def, plan));
      const sig = this.signalWaits.get(lid);
      if (sig) { extra.push(sig.handle, sig.res); }
      if (def.Type === CFN_STACK) {
        // awscc requires stack_name, which the CloudFormation type does not have: CloudFormation names the stack
        // <parent>-<logical id>-<random suffix>; the bridge uses the same rule as for a flattened nested stack
        const stackName = childStackName(this.stackNameLiteral, lid);
        (res as any).stackName = stackName;
        this.report.losses.push(`${lid} stack_name set to ${stackName} (CloudFormation adds a random suffix to the name of a stack it creates)`);
      }
      const gen = GENERATED_NAMES[def.Type];
      const given = gen && def.Properties?.[gen.property];
      if (gen && (given === undefined || (isCarrier(given) && given[CARRIER].t === 'null'))) {
        // a deploy-time Fn::If that may give AWS::NoValue is left as is (docs/known-limits.md)
        const name = cfnPhysicalName(this.stackNameLiteral, lid, gen.max);
        (res as any)[gen.attribute] = name;
        this.report.losses.push(`${lid} ${gen.property} set to ${name}: Cloud Control generates no name for ${def.Type}. CloudFormation adds a random `
          + 'suffix, so its replacement creates the new resource before deleting the old; with this fixed name Terraform deletes it first');
      }
      made.push(res);
    } else {
      const children = this.decompose(l1, lid, e, def.Properties ?? {}, where);
      this.cc.set(l1, { cfnType: def.Type, children });
      made.push(...Object.values(children));
    }
    // DependsOn is resolved after every resource is materialized: a decomposed target has no handle before
    if (def.DependsOn?.length) { this.pendingDeps.push({ lid, made, deps: def.DependsOn, where }); }
    // a DeletionPolicy on the CfnStack of a flattened nested stack governs all of its resources on delete, as in
    // CloudFormation (Snapshot only where the type supports it); its UpdateReplacePolicy governs only the stack resource
    const ownPolicy = (p: string) => (def[p] === 'Delete' ? undefined : def[p]);
    let inherited = ownPolicy('DeletionPolicy') === undefined ? this.inheritedPolicy('DeletionPolicy') : undefined;
    if (inherited === 'Snapshot' && !SNAPSHOT_TYPES.has(def.Type)) {
      this.report.losses.push(`${lid} DeletionPolicy=Snapshot of the flattened nested stack not applied: ${def.Type} does not support Snapshot`);
      inherited = undefined;
    }
    const policies: Record<string, any> = { DeletionPolicy: ownPolicy('DeletionPolicy') ?? inherited, UpdateReplacePolicy: ownPolicy('UpdateReplacePolicy') };
    const forget = this.opts.retainPolicy === 'forget' ? this.forgetPolicies(lid, def.Type, policies) : undefined;
    for (const r of made) {
      if (forget) { r.lifecycle = { ...(r.lifecycle ?? {}), destroy: false }; }
      for (const p of ['DeletionPolicy', 'UpdateReplacePolicy']) {
        const v = policies[p];
        if (v === undefined || this.opts.retainPolicy === 'forget') { continue; }
        if (this.opts.retainPolicy === 'prevent_destroy') {
          r.addOverride('lifecycle.prevent_destroy', true);
          this.report.losses.push(`${lid} ${p}=${v} approximated as lifecycle.prevent_destroy`);
        } else {
          this.report.losses.push(`${lid} ${p}=${v} has no Terraform equivalent: dropped (destroy deletes)`);
        }
      }
      const cdkPath = def.Metadata?.['aws:cdk:path'];
      if (cdkPath) { r.node.addMetadata('aws:cdk:path', cdkPath); }
      for (const k of Object.keys(def.Metadata ?? {})) {
        if (k === 'aws:cdk:path') { continue; }
        const holders = this.inlinedInit.get(lid);
        if (holders && INIT_KEYS.includes(k)) { this.report.warnings.push(`${lid} Metadata.${k} inlined into the user data of ${holders.join(', ')} (cfn-init reads ${METADATA_DIR}/${lid}.json)`); continue; }
        this.report.losses.push(`${lid} Metadata.${k} dropped`);
      }
    }
    this.report.mapping[lid] = { type: def.Type, tf: [...made, ...extra].map(r => `${r.terraformResourceType}.${r.friendlyUniqueId}`), path: l1.node.path };
  }

  /**
   * Values Cloud Control reads back in another form than the template writes, written in the read-back form (the same
   * value); otherwise every plan shows an update, and each update of a pipeline starts a new execution of it.
   * CodeBuild EncryptionKey `alias/x` reads back as the alias ARN; CodePipeline action Configuration values as strings.
   */
  private readBackForms(type: string, props: any): any {
    const isMap = (x: any) => x != null && typeof x === 'object' && !Array.isArray(x) && !isCarrier(x);
    if (type === 'AWS::CodeBuild::Project' && typeof props.EncryptionKey === 'string' && props.EncryptionKey.startsWith('alias/')) {
      const p = (name: string) => carrier({ t: 'pseudo', name });
      return { ...props, EncryptionKey: concatOf(['arn:', p('AWS::Partition'), ':kms:', p('AWS::Region'), ':', p('AWS::AccountId'), `:${props.EncryptionKey}`]) };
    }
    if (type === 'AWS::CodePipeline::Pipeline' && Array.isArray(props.Stages)) {
      const scalarText = (x: any) => (typeof x === 'boolean' || typeof x === 'number' ? String(x) : x);
      const action = (a: any) => (isMap(a) && isMap(a.Configuration)
        ? { ...a, Configuration: Object.fromEntries(Object.entries(a.Configuration).map(([k, x]) => [k, scalarText(x)])) } : a);
      return { ...props, Stages: props.Stages.map((s: any) => (isMap(s) && Array.isArray(s.Actions) ? { ...s, Actions: s.Actions.map(action) } : s)) };
    }
    return props;
  }

  /**
   * retainPolicy 'forget': true when the resource gets lifecycle.destroy = false (DeletionPolicy Retain,
   * RetainExceptOnCreate, or Snapshot on a type that supports it), with the differences from CloudFormation as losses.
   * With destroy = false, both tools forget the old object on replacement as well (docs/removal-policy.md).
   */
  private forgetPolicies(lid: string, type: string, policies: Record<string, any>): boolean {
    const del = policies.DeletionPolicy, rep = policies.UpdateReplacePolicy;
    const show = (v: any) => (typeof v === 'string' ? v : JSON.stringify(v));
    const keeps = del === 'Retain' || del === 'RetainExceptOnCreate' || (del === 'Snapshot' && SNAPSHOT_TYPES.has(type));
    if (!keeps) {
      if (del === 'Snapshot') { this.report.losses.push(`${lid} DeletionPolicy=Snapshot: ${type} does not support Snapshot (CloudFormation deletes it): destroy deletes`); }
      else if (del !== undefined) { this.report.losses.push(`${lid} DeletionPolicy=${show(del)} has no Terraform equivalent: dropped (destroy deletes)`); }
      if (rep !== undefined) { this.report.losses.push(`${lid} UpdateReplacePolicy=${show(rep)} without a retaining DeletionPolicy has no Terraform equivalent: dropped (replacement deletes the old object)`); }
      return false;
    }
    const replacement = rep === 'Retain' ? '' : rep === undefined
      ? '; replacement also forgets the old object, which CloudFormation deletes (UpdateReplacePolicy Delete)'
      : `; replacement forgets the old object where CloudFormation applies UpdateReplacePolicy=${show(rep)}`;
    const snapshot = del === 'Snapshot' ? '; no snapshot is taken: the resource itself is kept' : '';
    this.report.losses.push(`${lid} DeletionPolicy=${del}${rep === undefined ? '' : `, UpdateReplacePolicy=${show(rep)}`} `
      + `mapped to lifecycle.destroy = false: destroy forgets the object (kept in AWS, no longer managed)${snapshot}${replacement}; `
      + 'removing the resource from the app deletes it on Terraform (OpenTofu forgets it)');
    return true;
  }

  /** CFN_KEY_ALIASES applied (a warning per renamed key): the schema's key names for keys an aws-cdk L2 writes in another case */
  private cfnKeyAliases(type: string, lid: string, props: any): any {
    const table = CFN_KEY_ALIASES[type];
    if (!table) { return props; }
    const out = { ...props };
    for (const [prop, keys] of Object.entries(table)) {
      const v = out[prop];
      if (!v || typeof v !== 'object' || Array.isArray(v) || isCarrier(v)) { continue; }
      out[prop] = Object.fromEntries(Object.entries(v).map(([k, x]) => {
        if (!keys[k]) { return [k, x]; }
        this.report.warnings.push(`${lid} ${prop}.${k} read as ${keys[k]} (the CloudFormation schema's name)`);
        return [keys[k], x];
      }));
    }
    return out;
  }

  /**
   * CfnJson is not emitted: its handler returns JSON.parse(Value), which CloudFormation needs only because a template
   * cannot compute an object key. `GetAtt Value` is the value itself (cfnJsonValue), rendered in place (a token key
   * becomes zipmap()). Its provider's Role and Handler serve only CfnJson here (this backend's stringify never
   * builds CfnUtils' other resource), so they are not emitted either, nor the handler's asset.
   */
  private foldCfnJson(l1: cdk.CfnResource, lid: string, def: any) {
    const what = def.Type === CFN_JSON ? `${def.Type} folded: GetAtt Value is rendered in place (no custom resource)` : `${def.Type} of the CfnJson provider not emitted (CfnJson is folded)`;
    this.report.warnings.push(`${lid} ${what}`);
    const key = def.Type === 'AWS::Lambda::Function' ? def.Properties?.Code?.S3Key : undefined;
    if (typeof key === 'string') { (this.root.cdkStack.synthesizer as any).dropFileAsset?.(key); }
    this.report.mapping[lid] = { type: def.Type, tf: [], path: l1.node.path };
  }

  /** `GetAtt <CfnJson>.Value`: the parsed Value, as the handler returns it */
  private cfnJsonValue(lid: string, attr: string): any {
    const v = this.folded.get(lid)?.def.Properties?.Value;
    if (attr !== 'Value' || v === undefined) { throw new Error(`[cdktn-bridge] ${lid}.${attr}: a folded CfnJson has only GetAtt Value`); }
    if (isCarrier(v) && v[CARRIER].t === 'json') { return this.val((v[CARRIER] as any).value); }
    return Fn.jsondecode(this.str(v)); // a hand-written Custom::AWSCDKCfnJson whose Value is a string
  }

  // ---------------------------------------------------------------- UpdatePolicy / CreationPolicy (policies.ts)

  private get dropPolicies(): boolean { return cfnTrue(this.cdkStack.node.tryGetContext(DROP_UNSUPPORTED_POLICIES_CONTEXT)); }

  /** validate the policies; unsupported ones are an error unless the opt-in drops them (a loss each) */
  private policyPlan(lid: string, raw: any, where: string): PolicyPlan {
    const def = this.policyDef(raw, where);
    const plan = planPolicies(def.Type, def, where);
    if (plan.unsupported.length) {
      if (!this.dropPolicies) { throw new Error(unsupportedMessage(where, def.Type, plan)); }
      for (const u of plan.unsupported) { this.report.losses.push(dropLoss(lid, u.key, u.need)); }
    }
    if (plan.willReplace && def.Properties?.AutoScalingGroupName !== undefined) {
      const name = typeof def.Properties.AutoScalingGroupName === 'string' ? ` "${def.Properties.AutoScalingGroupName}"` : '';
      this.report.warnings.push(`${where}: Auto Scaling group ${lid} has an explicit AutoScalingGroupName${name} and UpdatePolicy.AutoScalingReplacingUpdate: `
        + 'synthesized with create_before_destroy, but a replacement fails at apply with AlreadyExists (two groups cannot share a name), as it does in CloudFormation');
    }
    // Cloud Control always updates these in place (EngineVersion, NumNodeGroups/NodeGroupConfiguration are not createOnly)
    const inPlace = (key: string, what: string) => {
      const v = def.UpdatePolicy?.[key];
      if (v === true) { return; }
      const how = v === DEPLOY_TIME ? `depends on deploy-time values (${this.inputsOf(raw.UpdatePolicy?.[key]).join(', ')}), so it may be false` : 'absent or false';
      this.report.losses.push(`${lid} UpdatePolicy.${key} ${how}: ${what}`);
    };
    if (def.Type === 'AWS::OpenSearchService::Domain') {
      inPlace('EnableVersionUpgrade', 'an EngineVersion change upgrades the domain in place (CloudFormation would replace it)');
    }
    if (def.Type === 'AWS::ElastiCache::ReplicationGroup') {
      inPlace('UseOnlineResharding', 'a NumNodeGroups/NodeGroupConfiguration change is applied in place (CloudFormation would replace the replication group)');
    }
    return plan;
  }

  /**
   * UpdatePolicy / CreationPolicy as CloudFormation applies them. The def is folded, so an Fn::If decided at synth is
   * already its branch; here a NoValue attribute, key or field is absent, and a flag the bridge acts on (POLICY_FLAGS)
   * becomes a synth-time boolean (pinned parameters, defaults of nested parameters, pseudo parameters of a concrete env).
   * A deploy-time Fn::If, or a deploy-time strict flag, is an error naming its inputs; a deploy-time non-strict flag is
   * DEPLOY_TIME (policyPlan records the loss).
   */
  private policyDef(def: any, where: string): any {
    const out = { ...def };
    const isNull = (x: any) => isCarrier(x) && x[CARRIER].t === 'null';
    const isMap = (x: any) => x != null && typeof x === 'object' && !Array.isArray(x) && !isCarrier(x);
    const flag = (at: string, x: any) => {
      const rule = POLICY_FLAGS[at];
      if (!rule) { return x; }
      const c = this.constOf(x);
      if (c.c) { return cfnBool(c.v, `${where}: ${at}`); }
      if (!rule.strict) { return DEPLOY_TIME; }
      throw this.deployTimePolicy(where, at, x, 'the bridge decides it at synth (it chooses Terraform lifecycle settings, which are fixed in the configuration)');
    };
    for (const attr of ['UpdatePolicy', 'CreationPolicy']) {
      const body = def[attr];
      if (body === undefined) { continue; }
      if (isNull(body)) { delete out[attr]; continue; }
      if (isCarrier(body)) { throw this.deployTimePolicy(where, attr, body, 'the bridge maps the policy at synth'); }
      if (!isMap(body)) { continue; } // planPolicies: not an object
      const keys: Record<string, any> = {};
      for (const [key, v] of Object.entries<any>(body)) {
        if (isNull(v)) { continue; }
        if (isCarrier(v) && POLICY_FLAGS[`${attr}.${key}`]) { keys[key] = flag(`${attr}.${key}`, v); continue; }
        if (isCarrier(v)) { throw this.deployTimePolicy(where, `${attr}.${key}`, v, 'the bridge maps the policy at synth'); }
        if (!isMap(v)) { keys[key] = flag(`${attr}.${key}`, v); continue; }
        keys[key] = Object.fromEntries(Object.entries<any>(v).filter(([, x]) => !isNull(x)).map(([f, x]) => [f, flag(`${attr}.${key}.${f}`, x)]));
      }
      out[attr] = keys;
    }
    return out;
  }

  /** the error for a policy value only known at deploy (a Fn::If on a deploy-time condition, a parameter that is not pinned) */
  private deployTimePolicy(where: string, at: string, v: any, why: string): Error {
    return new Error(`[cdktn-bridge] ${where}: ${at} depends on deploy-time values (${this.inputsOf(v).join(', ')}); ${why}. `
      + `Fix the input at synth with context "${PARAMETER_VALUES_CONTEXT}": {"<ParameterLogicalId>": <value>} (parameters`
      + `${this.parentBridge ? ' of the top-level stack: a nested parameter takes the value its parent passes' : ''}), or give the stack a concrete env (pseudo parameters)`);
  }

  /** the deploy-time inputs of a value, for messages: an Fn::If names its condition's inputs */
  private inputsOf(v: any): string[] {
    if (isCarrier(v) && v[CARRIER].t === 'if') {
      const n = v[CARRIER] as any;
      const c = this.condition(condName(n.cond));
      return c.c ? this.inputsOf(c.v ? n.a : n.b) : this.deployInputsOf(c.node).map(i => `${i} via condition ${condName(n.cond)}`);
    }
    return this.deployInputsOf(v);
  }

  /** AWS::CloudFormation::WaitCondition(Handle): emitted by prepareSignals; here its DependsOn, policies and mapping */
  private waitConditionType(l1: cdk.CfnResource, lid: string, def: any, where: string) {
    const res = this.waitHandles.get(lid) ?? this.waitConditions.get(lid);
    if (!res) { throw new Error(`[cdktn-bridge] ${where}: ${def.Type} was not prepared`); }
    if (def.UpdatePolicy !== undefined) { throw new Error(`[cdktn-bridge] ${where}: UpdatePolicy is not a CloudFormation attribute of ${def.Type}`); }
    if (def.DependsOn?.length) { this.pendingDeps.push({ lid, made: [res], deps: def.DependsOn, where }); }
    for (const p of ['DeletionPolicy', 'UpdateReplacePolicy']) {
      if (def[p] !== undefined && def[p] !== 'Delete') { this.report.losses.push(`${lid} ${p}=${def[p]} has no Terraform equivalent: dropped (destroy deletes)`); }
    }
    for (const k of Object.keys(def.Metadata ?? {})) { if (k !== 'aws:cdk:path') { this.report.losses.push(`${lid} Metadata.${k} dropped`); } }
    if (def.Type === WAIT_CONDITION) { this.report.losses.push(`${lid} ${WAIT_CONDITION} approximated: a FAILURE or timeout fails the apply with no rollback; ${URL_RENEWAL_LOSS}`); }
    const extra = def.Type === 'AWS::CloudFormation::WaitCondition' && this.waitHandles.has(`${lid}#implicit`) ? [this.waitHandles.get(`${lid}#implicit`)!] : [];
    this.report.mapping[lid] = { type: def.Type, tf: [...extra, res].map(r => `${r.terraformResourceType}.${r.friendlyUniqueId}`), path: l1.node.path };
  }

  /**
   * The supported Auto Scaling group policies (rolling-update design §3, §5): ScheduledAction → ignore_changes on the
   * sizes only when a scheduled action targets the group; ReplacingUpdate → create_before_destroy + replace_triggered_by
   * a terraform_data over the replacement triggers, and create_before_destroy on the resources replaced with the group.
   * Targets are found in this stack and its nested stacks (groupsNamedBy); a scheduled action in another top-level stack
   * reports itself (noteForeignAction). Returns the bridge-owned resources it created.
   */
  private applyPolicies(l1: cdk.CfnResource, res: TerraformResource, lid: string, def: any, plan: PolicyPlan): TerraformResource[] {
    if (def.Type !== ASG_TYPE) { return []; }
    this.report.warnings.push(`${lid} awscc_autoscaling_auto_scaling_group: in-place updates of the group currently fail at apply (the Cloud Control handler refuses the `
      + 'SuspendedProcesses it reads back; hashicorp/terraform-provider-awscc#3440). Create and delete work; a size, subnet or other property edit does not');
    const lc: any = { ...(res.lifecycle ?? {}) };
    const made: TerraformResource[] = [];
    /** resources of this module of `type` whose property at `at` names this group, with their bridge */
    const targeting = (type: string, at: (p: any) => any) => this.root.group.flatMap(x => (x.skipped ? [] : x.items
      .filter(i => i.section === 'Resources' && i.def.Type === type && !x.absent.has(i.lid) && x.groupsNamedBy(at(i.def.Properties ?? {})).some(t => t.b === this && t.lid === lid))
      .map(i => ({ x, it: i, label: x === this ? i.lid : `${i.lid} (${x.parentBridge ? 'nested stack' : 'stack'} ${x.cdkStack.node.path})` }))));
    if (plan.willReplace) {
      const input: Record<string, any> = {};
      for (const k of REPLACE_TRIGGERS) { if (def.Properties?.[k] !== undefined) { input[k] = this.triggerValue(def.Properties[k]); } }
      const trigger = this.own(new DataResource(l1, 'CcReplaceTrigger', { input }));
      trigger.overrideLogicalId(this.tfName(`${lid}_ReplaceTrigger`));
      made.push(trigger);
      lc.createBeforeDestroy = true;
      // the plain address: core renders a dependable here as "${terraform_data.x}", which terraform and tofu reject in JSON
      lc.replaceTriggeredBy = [...(lc.replaceTriggeredBy ?? []), `${trigger.terraformResourceType}.${trigger.friendlyUniqueId}`];
      const dependents: string[] = [];
      for (const [type, d] of Object.entries(ASG_DEPENDENTS)) {
        for (const { x, it, label } of targeting(type, p => d.path.reduce((o: any, k) => o?.[k], p))) {
          if (d.named && it.def.Properties?.[d.named] !== undefined) {
            throw new Error(`[cdktn-bridge] ${it.el.node.path} (${it.lid}): ${type} has an explicit ${d.named} and is replaced with Auto Scaling group ${lid} `
              + '(UpdatePolicy.AutoScalingReplacingUpdate): create_before_destroy cannot create a second one with the same name. Remove the name or the replacing update');
          }
          const h = x.resourceFor(it.el as cdk.CfnResource) as TerraformResource;
          h.lifecycle = { ...(h.lifecycle ?? {}), createBeforeDestroy: true };
          dependents.push(label);
        }
      }
      const keys = Object.keys(input);
      this.report.losses.push(`${lid} UpdatePolicy.AutoScalingReplacingUpdate approximated: create_before_destroy + replace_triggered_by terraform_data.${trigger.friendlyUniqueId} `
        + `over ${keys.length ? keys.join(', ') : 'no trigger property (the group is never replaced)'}`
        + (dependents.length ? `; replaced with it (create_before_destroy): ${dependents.join(', ')}` : '')
        + '. Differs from CloudFormation: the old group is destroyed without waiting for signals or capacity on the new one, and a failed apply leaves the old group deposed until the next apply instead of rolling back to it. '
        + 'The trigger compares what is known at plan: literal text, parameters and data sources by value, other resources by identity (README "ReplacingUpdate trigger")');
      if (def.Properties?.MixedInstancesPolicy !== undefined) {
        this.report.losses.push(`${lid} MixedInstancesPolicy is not a replacement trigger: a change of its launch template (or of the template's data) updates the group in place and running instances keep the old template. `
          + 'CloudFormation documents only LaunchConfigurationName, LaunchTemplate, VPCZoneIdentifier and PlacementGroup as replacing-update triggers; what it does on a MixedInstancesPolicy change is unverified');
      }
    }
    if (plan.rolling && plan.willReplace) {
      this.report.warnings.push(`${lid} UpdatePolicy.AutoScalingRollingUpdate not mapped: AutoScalingReplacingUpdate WillReplace true takes precedence, as in CloudFormation`);
    } else if (plan.rolling || plan.refresh) {
      made.push(this.updatePolicy(l1, res, lid, def, plan, lc));
    }
    if (Object.keys(lc).length) { res.lifecycle = lc; }
    this.asgs.set(lid, { res, plan, reported: new Set() });
    this.scheduledSizes(lid, targeting(SCHEDULED_ACTION, p => p.AutoScalingGroupName).map(t => t.label));
    this.scheduledSizes(lid, this.foreignActions.get(lid) ?? []);
    return made;
  }

  /** UpdatePolicy.AutoScalingScheduledAction: ignore_changes on the sizes once a scheduled action targets the group (a loss per call with new actions) */
  private scheduledSizes(lid: string, actions: string[]) {
    const st = this.asgs.get(lid);
    if (!st || !st.plan.ignoreUnmodifiedSizes) { return; }
    const fresh = actions.filter(a => !st.reported.has(a));
    if (!fresh.length) { return; }
    fresh.forEach(a => st.reported.add(a));
    const lc: any = { ...(st.res.lifecycle ?? {}) };
    lc.ignoreChanges = [...new Set([...(lc.ignoreChanges ?? []), ...SIZE_ATTRIBUTES])];
    st.res.lifecycle = lc;
    this.report.losses.push(`${lid} UpdatePolicy.AutoScalingScheduledAction: ignore_changes on ${SIZE_ATTRIBUTES.join(', ')} because ScheduledAction ${fresh.join(', ')} targets the group: `
      + 'a size edit in the template is not applied either (CloudFormation applies sizes the template changes and keeps only those the scheduled action changed)');
  }

  /**
   * RollingUpdate / InstanceRefresh → cfncompat_autoscaling_update_policy (cfncompat RFC 009 §1, §4). With a launch template
   * or mixed instances policy it owns the switch (mode B: desired configuration, ignore_changes on the group); with a
   * launch configuration it rolls to what the group already has (mode A).
   */
  private updatePolicy(l1: cdk.CfnResource, res: TerraformResource, lid: string, def: any, plan: PolicyPlan, lc: any): TerraformResource {
    const where = `${l1.node.path} (${lid})`;
    const p = def.Properties ?? {};
    const present = (k: string) => p[k] !== undefined && !(isCarrier(p[k]) && p[k][CARRIER].t === 'null');
    const key = plan.rolling ? 'UpdatePolicy.AutoScalingRollingUpdate' : 'UpdatePolicy.AutoScalingInstanceRefresh';
    const modeB = present('LaunchTemplate') || present('MixedInstancesPolicy');
    const g: any = res;
    const triggers: Record<string, string> = {};
    // CloudFormation's roll triggers (UpdatePolicy reference): RollingUpdate and InstanceRefresh lists differ
    const keys = plan.rolling
      ? ['launch_configuration_name', 'launch_template', 'vpc_zone_identifier', 'placement_group', ...(present('MixedInstancesPolicy') ? ['mixed_instances_policy'] : [])]
      : ['launch_template', 'mixed_instances_policy', 'vpc_zone_identifier', 'availability_zones', 'availability_zone_ids', 'placement_group'];
    const cfnKey: Record<string, string> = {
      launch_configuration_name: 'LaunchConfigurationName', launch_template: 'LaunchTemplate', vpc_zone_identifier: 'VPCZoneIdentifier',
      placement_group: 'PlacementGroup', mixed_instances_policy: 'MixedInstancesPolicy', availability_zones: 'AvailabilityZones', availability_zone_ids: 'AvailabilityZoneIds',
    };
    for (const k of keys) {
      const c = cfnKey[k];
      if (!present(c)) { triggers[k] = ''; continue; }
      if (k === 'launch_template') { triggers[k] = this.templateTrigger(p.LaunchTemplate); continue; }
      if (k === 'mixed_instances_policy') { triggers[k] = Fn.sha256(Fn.jsonencode(new HclExpr(exprData(this.val(this.versionsAsData(p.MixedInstancesPolicy)))) as any)); continue; }
      if (k === 'vpc_zone_identifier') { triggers[k] = Fn.join(',', g.vpcZoneIdentifier); continue; }
      const x = this.attrValue(p[c]);
      triggers[k] = typeof x === 'string' ? x : Fn.join(',', x);
    }
    const cfg: any = { autoScalingGroupName: g.autoScalingGroupName, triggers };
    if (modeB) { this.refuseSsmAliasAmi(present('LaunchTemplate') ? [p.LaunchTemplate] : mixedSpecs(p.MixedInstancesPolicy), where); }
    if (present('LaunchTemplate')) {
      cfg.launchTemplate = this.desiredTemplate(p.LaunchTemplate, `${where}: LaunchTemplate`);
    } else if (present('MixedInstancesPolicy')) {
      this.desiredMixedVersions(p.MixedInstancesPolicy, `${where}: MixedInstancesPolicy`);
      cfg.mixedInstancesPolicyJson = Fn.jsonencode(new HclExpr(exprData(this.val(this.mixedJsonTypes(this.withoutLatestVersions(p.MixedInstancesPolicy), [])))) as any);
    }
    if (modeB) { lc.ignoreChanges = [...new Set([...(lc.ignoreChanges ?? []), 'launch_template', 'mixed_instances_policy'])]; }
    if (plan.rolling) {
      const r = plan.rolling;
      cfg.rollingUpdate = {
        max_batch_size: r.MaxBatchSize === undefined ? undefined : this.policyNumber(r.MaxBatchSize, `${where}: ${key}.MaxBatchSize`),
        min_instances_in_service: r.MinInstancesInService === undefined ? undefined : this.policyNumber(r.MinInstancesInService, `${where}: ${key}.MinInstancesInService`),
        pause_time: r.PauseTime === undefined ? undefined : this.attrValue(r.PauseTime),
        suspend_processes: r.SuspendProcesses === undefined ? undefined : this.attrValue(r.SuspendProcesses),
      };
    } else {
      const ir = plan.refresh!;
      const pr = ir.Preferences ?? {};
      const n = (f: string) => (pr[f] === undefined ? undefined : this.policyNumber(pr[f], `${where}: ${key}.Preferences.${f}`));
      const v = (f: string) => (pr[f] === undefined ? undefined : this.attrValue(pr[f]));
      const alarms = pr.AlarmSpecification;
      if (alarms !== undefined && (alarms === null || typeof alarms !== 'object' || Object.keys(alarms).some(k => k !== 'Alarms'))) {
        throw new Error(`[cdktn-bridge] ${where}: ${key}.Preferences.AlarmSpecification is not {Alarms}`);
      }
      cfg.instanceRefresh = {
        strategy: ir.Strategy === undefined ? undefined : this.attrValue(ir.Strategy),
        preferences: ir.Preferences === undefined ? undefined : {
          min_healthy_percentage: n('MinHealthyPercentage'), max_healthy_percentage: n('MaxHealthyPercentage'), instance_warmup: n('InstanceWarmup'),
          skip_matching: v('SkipMatching'), checkpoint_percentages: pr.CheckpointPercentages === undefined ? undefined : (Array.isArray(pr.CheckpointPercentages)
            ? pr.CheckpointPercentages.map((x: any, i: number) => this.policyNumber(x, `${where}: ${key}.Preferences.CheckpointPercentages[${i}]`)) : this.val(pr.CheckpointPercentages)),
          checkpoint_delay: n('CheckpointDelay'), bake_time: n('BakeTime'),
          alarm_specification: alarms === undefined ? undefined : { alarms: alarms.Alarms === undefined ? undefined : this.attrValue(alarms.Alarms) },
          scale_in_protected_instances: v('ScaleInProtectedInstances'), standby_instances: v('StandbyInstances'),
        },
      };
    }
    const up = this.own(new CfncompatAutoscalingUpdatePolicy(l1, 'CcUpdatePolicy', cfg));
    up.overrideLogicalId(this.tfName(`${lid}_UpdatePolicy`));
    this.root.pinCfncompat(UPDATE_POLICY_CFNCOMPAT_VERSION);
    const inputs = this.inputsClosure([def.Properties, def.UpdatePolicy, ...(def.DependsOn ?? []).map((d: string) => ({ [CARRIER]: { t: 'ref', lid: d, type: '', attr: 'Ref' } }))]);
    inputs.add(lid);
    this.rolls.set(lid, { res: up, inputs });
    const tf = `${UPDATE_POLICY_RESOURCE}.${up.friendlyUniqueId}`;
    if (modeB) {
      this.report.losses.push(`${lid} ${key} approximated: ${tf} rolls the instances with an EC2 Auto Scaling instance refresh carrying the ${present('LaunchTemplate') ? 'launch template' : 'mixed instances policy'} `
        + 'as its desired configuration with AutoRollback (the group ignores changes to launch_template and mixed_instances_policy; the refresh saves them on success). '
        + `${plan.rolling ? 'Batch size, in-service floor and PauseTime are translated to refresh percentages and instance warmup against the live desired capacity (approximate batch arithmetic). ' : ''}`
        + 'A failed roll reverts only the template or mixed instances policy: other group properties changed in the same apply stay changed, unlike a CloudFormation rollback. '
        + 'Its create rolls nothing: a policy added to a deployed group in the same apply as a template or mixed instances policy change leaves the group on the old one '
        + '(the group ignores it, the policy records it) until the next change, where CloudFormation rolls under the new policy; apply the policy first, then the change. '
        + 'Moving a deployed group from a launch configuration to this shape is the same case: the group drops launch_configuration_name without taking the template (outcome at apply unverified)');
    } else {
      this.report.losses.push(`${lid} ${key} approximated: ${tf} rolls the instances with an EC2 Auto Scaling instance refresh after the group update (launch configuration: no desired configuration, so no AutoRollback). `
        + 'A failed roll leaves a mixed fleet and the group on the new launch configuration; CloudFormation rolls back to the old one. '
        + 'Its create rolls nothing: a policy added to a deployed group in the same apply as a launch configuration change updates the group without rolling the instances, where CloudFormation rolls them');
    }
    if (plan.rolling && present('MixedInstancesPolicy')) {
      this.report.losses.push(`${lid} MixedInstancesPolicy is a roll trigger here (${tf} triggers.mixed_instances_policy): CloudFormation's AutoScalingRollingUpdate trigger list does not name it, but with ignore_changes on the group `
        + 'a mixed instances policy change would otherwise never be applied. A change rolls the instances where CloudFormation may update the group in place');
    }
    return up;
  }

  /** the launch_template trigger (RFC 009 §4): the template's id and data hashed, not latest_version_number (stale at plan) */
  private templateTrigger(spec: any): string {
    const t = this.sameTemplate(spec);
    if (t) { return Fn.sha256(Fn.jsonencode([t.res.getStringAttribute('launch_template_id'), t.res.interpolationForAttribute('launch_template_data')])); }
    return Fn.sha256(Fn.jsonencode(new HclExpr(exprData(this.val(this.versionsAsData(spec)))) as any));
  }

  /** {LaunchTemplateId|Name: Ref/GetAtt X, Version: GetAtt X.LatestVersionNumber} of one template of this stack: its handle */
  private sameTemplate(spec: any): { lid: string; res: TerraformResource } | undefined {
    const n = (v: any) => (isCarrier(v) && v[CARRIER].t === 'ref' && v[CARRIER].type === 'AWS::EC2::LaunchTemplate' ? v[CARRIER] as any : undefined);
    const ver = n(spec?.Version);
    const id = n(spec?.LaunchTemplateId ?? spec?.LaunchTemplateName);
    if (!ver || !id || ver.lid !== id.lid || ver.attr !== 'LatestVersionNumber' || Object.values(spec).filter(x => x !== undefined).length !== 2) { return undefined; }
    const el = this.l1ByLid.get(ver.lid);
    if (!el || this.absent.has(ver.lid) || entryOf('AWS::EC2::LaunchTemplate').state !== 'generated') { return undefined; }
    return { lid: ver.lid, res: this.resourceFor(el as cdk.CfnResource) as TerraformResource };
  }

  /** a value with each GetAtt <LaunchTemplate>.LatestVersionNumber|DefaultVersionNumber replaced by a hash of the template's id and data */
  private versionsAsData(v: any): any {
    if (isCarrier(v)) {
      const n = v[CARRIER] as any;
      if (n.t === 'ref' && n.type === 'AWS::EC2::LaunchTemplate' && (n.attr === 'LatestVersionNumber' || n.attr === 'DefaultVersionNumber') && this.l1ByLid.has(n.lid)) {
        const lt = this.resourceFor(this.l1ByLid.get(n.lid) as cdk.CfnResource) as TerraformResource;
        const h = Fn.sha256(Fn.jsonencode([lt.getStringAttribute('launch_template_id'), lt.interpolationForAttribute('launch_template_data')]));
        return carrier({ t: 'tf', id: tfValues.push(h) - 1, kind: 'string' });
      }
      return v;
    }
    if (Array.isArray(v)) { return v.map(x => this.versionsAsData(x)); }
    if (v && typeof v === 'object') { return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.versionsAsData(x)])); }
    return v;
  }

  /**
   * The desired launch template (RFC 009 §4): a version unset means the latest number, resolved at apply, which is
   * what GetAtt LatestVersionNumber stands for; $Latest and $Default are refused (no rollback with them).
   */
  private desiredTemplate(spec: any, at: string): any {
    if (!spec || typeof spec !== 'object' || isCarrier(spec)) { throw new Error(`[cdktn-bridge] ${at} is not a literal LaunchTemplateSpecification`); }
    const out: any = {};
    for (const k of Object.keys(spec)) { if (!['LaunchTemplateId', 'LaunchTemplateName', 'Version'].includes(k)) { throw new Error(`[cdktn-bridge] ${at}.${k} is not a LaunchTemplateSpecification field`); } }
    if (spec.LaunchTemplateId !== undefined) { out.launch_template_id = this.attrValue(spec.LaunchTemplateId); }
    if (spec.LaunchTemplateName !== undefined) { out.launch_template_name = this.attrValue(spec.LaunchTemplateName); }
    const version = this.desiredVersion(spec.Version, `${at}.Version`);
    if (version !== undefined) { out.version = version; }
    return out;
  }

  /** a launch template version for the desired configuration: undefined = the latest number at apply */
  private desiredVersion(v: any, at: string): any {
    const why = 'cfncompat_autoscaling_update_policy refuses it because Auto Scaling cannot roll back to it (cfncompat RFC 009 §4)';
    if (v === undefined) { throw new Error(`[cdktn-bridge] ${at} is unset, which Auto Scaling reads as $Default: ${why}`); }
    if (isCarrier(v) && v[CARRIER].t === 'ref' && v[CARRIER].type === 'AWS::EC2::LaunchTemplate') {
      const a = (v[CARRIER] as any).attr;
      if (a === 'LatestVersionNumber') { return undefined; }
      throw new Error(`[cdktn-bridge] ${at} is GetAtt ${(v[CARRIER] as any).lid}.${a}: awscc plans it from state (stale when the template changes), and the update policy can only resolve the latest version at apply. Use LatestVersionNumber`);
    }
    const c = this.constOf(v);
    if (c.c && (c.v === '$Latest' || c.v === '$Default')) { throw new Error(`[cdktn-bridge] ${at} is ${c.v}: ${why}`); }
    if (c.c) { return String(c.v); }
    return this.attrValue(v);
  }

  /**
   * A template of this stack whose ImageId is an EC2 SSM alias (resolve:ssm:): the provider refuses every roll of it,
   * because Auto Scaling refuses AutoRollback for such templates (cfncompat RFC 009 §4), so it is refused at synth.
   */
  private refuseSsmAliasAmi(specs: any[], where: string) {
    const lt = 'AWS::EC2::LaunchTemplate';
    const templates = this.items.filter(i => i.section === 'Resources' && i.def.Type === lt && !this.absent.has(i.lid));
    for (const spec of specs) {
      const ids = [spec?.LaunchTemplateId, spec?.Version].filter(v => isCarrier(v) && v[CARRIER].t === 'ref' && v[CARRIER].type === lt).map(v => (v[CARRIER] as any).lid);
      const name = this.constOf(spec?.LaunchTemplateName);
      if (name.c && typeof name.v === 'string') { ids.push(...templates.filter(t => { const n = this.constOf(t.def.Properties?.LaunchTemplateName); return n.c && n.v === name.v; }).map(t => t.lid)); }
      for (const t of templates.filter(x => ids.includes(x.lid))) {
        const image = t.def.Properties?.LaunchTemplateData?.ImageId;
        const c = this.constOf(image);
        const alias = [...(c.c ? [c.v] : []), ...stringsIn(image)].find(x => typeof x === 'string' && x.startsWith('resolve:ssm:'));
        if (alias === undefined) { continue; }
        throw new Error(`[cdktn-bridge] ${where}: launch template ${t.lid} takes its AMI from an SSM parameter at launch (${alias}), and cfncompat_autoscaling_update_policy `
          + 'refuses to roll such a template because Auto Scaling refuses AutoRollback for it (cfncompat RFC 009 §4). Resolve the AMI id into the template '
          + '(for example ec2.MachineImage.latestAmazonLinux2023() or fromSsmParameter(), resolved at deploy) or use AutoScalingReplacingUpdate');
      }
    }
  }

  /** every launch template specification of a mixed instances policy, checked as desiredVersion does */
  private desiredMixedVersions(mip: any, at: string) {
    const lt = mip?.LaunchTemplate;
    if (lt?.LaunchTemplateSpecification !== undefined) { this.desiredVersion(lt.LaunchTemplateSpecification.Version, `${at}.LaunchTemplate.LaunchTemplateSpecification.Version`); }
    (Array.isArray(lt?.Overrides) ? lt.Overrides : []).forEach((o: any, i: number) => {
      if (o?.LaunchTemplateSpecification !== undefined) { this.desiredVersion(o.LaunchTemplateSpecification.Version, `${at}.LaunchTemplate.Overrides[${i}].LaunchTemplateSpecification.Version`); }
    });
  }

  /**
   * A mixed instances policy with each leaf in the JSON type the provider's strict decode wants (the Auto Scaling API
   * types, RFC 009 §11): CloudFormation also accepts numeric and boolean text, and numbers in its string fields.
   */
  private mixedJsonTypes(v: any, at: string[]): any {
    if (Array.isArray(v)) { return v.map(x => this.mixedJsonTypes(x, at)); }
    if (v && typeof v === 'object' && !isCarrier(v)) { return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.mixedJsonTypes(x, [...at, k])])); }
    const kind = mixedFieldKind(at);
    if (!kind || v === undefined || v === null) { return v; }
    const c = this.constOf(v);
    if (!c.c) { // a deploy-time value: converted by Terraform
      const f = kind === 'number' ? Fn.tonumber : kind === 'bool' ? Fn.tobool : Fn.tostring;
      return carrier({ t: 'tf', id: tfValues.push(f(this.val(v))) - 1, kind: kind === 'bool' ? 'bool' : kind });
    }
    const x = c.v;
    if (kind === 'string') { return typeof x === 'number' || typeof x === 'boolean' ? String(x) : x; }
    if (kind === 'bool') { return typeof x === 'string' && /^(true|false)$/i.test(x) ? x.toLowerCase() === 'true' : x; }
    return typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x.trim()) ? Number(x) : x;
  }

  /** a mixed instances policy with each Version that is GetAtt LatestVersionNumber removed (the provider resolves the latest number) */
  private withoutLatestVersions(v: any): any {
    if (Array.isArray(v)) { return v.map(x => this.withoutLatestVersions(x)); }
    if (!v || typeof v !== 'object' || isCarrier(v)) { return v; }
    return Object.fromEntries(Object.entries(v).filter(([k, x]) => !(k === 'Version' && isCarrier(x) && x[CARRIER].t === 'ref' && (x[CARRIER] as any).attr === 'LatestVersionNumber'))
      .map(([k, x]) => [k, this.withoutLatestVersions(x)]));
  }

  /** a value in an attribute position of a bridge-built resource: literal text escaped, a deploy-time Fn::If as an expression */
  private attrValue(v: any): any {
    const x = this.val(v);
    return containsIf(x) ? exprToken(exprData(x)) : strings(x, cfnText);
  }

  /** an integer policy field: a number or numeric text at synth, else the deploy-time value */
  private policyNumber(v: any, at: string): any {
    const c = this.constOf(v);
    if (!c.c) { return this.val(v); }
    const x = typeof c.v === 'string' && /^-?\d+$/.test(c.v.trim()) ? Number(c.v) : c.v;
    if (typeof x !== 'number' || !Number.isInteger(x)) { throw new Error(`[cdktn-bridge] ${at} is ${JSON.stringify(c.v)}: not an integer`); }
    return x;
  }

  /** logical ids of this stack that `roots` refer to, followed through references and DependsOn */
  private inputsClosure(roots: any[]): Set<string> {
    const seen = new Set<string>();
    const queue = roots.flatMap(r => [...refsIn(r)]);
    while (queue.length) {
      const id = queue.pop()!;
      if (seen.has(id)) { continue; }
      seen.add(id);
      const it = this.items.find(i => i.section === 'Resources' && i.lid === id);
      if (!it) { continue; }
      queue.push(...refsIn(it.def.Properties), ...(it.def.DependsOn ?? []));
    }
    return seen;
  }

  /**
   * Resources of this stack that refer to a rolled group wait for its roll (depends_on), as they wait for the group
   * update in CloudFormation; those the update policy itself depends on are left out (a cycle).
   */
  private waitForRolls() {
    for (const [g, roll] of this.rolls) {
      for (const it of this.items) {
        if (it.section !== 'Resources' || roll.inputs.has(it.lid) || this.absent.has(it.lid) || this.folded.has(it.lid)) { continue; }
        if (!refersTo(it.def.Properties, g)) { continue; }
        const h = this.cc.get(it.el);
        const rs = h instanceof TerraformResource ? [h] : h ? Object.values((h as Decomposed).children) : [];
        for (const r of rs) { r.dependsOn = [...new Set([...(r.dependsOn ?? []), dependable(roll.res)])]; }
      }
    }
  }

  // ---------------------------------------------------------------- managed policy attachments (docs/other-mappings.md)

  /**
   * ManagedPolicy Roles/Users/Groups → the principals' ManagedPolicyArns (Cloud Control's policy delete does not detach, a
   * principal's does), plus create_before_destroy. A list stays (a loss) if an entry cannot move, if moving makes a cycle,
   * or if a principal is also attached by a list that stays (its managed_policy_arns would read that one back every plan).
   */
  private attachManagedPolicies() {
    const MANAGED_POLICY = 'AWS::IAM::ManagedPolicy';
    const LISTS: Record<string, string> = { Roles: 'AWS::IAM::Role', Users: 'AWS::IAM::User', Groups: 'AWS::IAM::Group' };
    type Item = { el: cdk.CfnElement; lid: string; def: any };
    type Target = { b: StackBridge; it: Item };
    type List = { b: StackBridge; it: Item; prop: string; entries: Array<Target | string> };
    const group = this.group.filter(b => !b.skipped);
    const key = (b: StackBridge, lid: string) => `${group.indexOf(b)}:${lid}`;
    const lists: List[] = [];
    for (const b of group) {
      for (const it of b.items) {
        if (it.section !== 'Resources' || it.def.Type !== MANAGED_POLICY || b.absent.has(it.lid)) { continue; }
        for (const [prop, type] of Object.entries(LISTS)) {
          const v = it.def.Properties?.[prop];
          if (v === undefined) { continue; }
          // an entry that a false Condition removed is a null carrier: nothing to attach
          const live = Array.isArray(v) ? v.filter(e => !(isCarrier(e) && e[CARRIER].t === 'null')) : undefined;
          lists.push({ b, it, prop, entries: live ? live.map(e => b.principalOf(e, type)) : ['the list is one token'] });
        }
      }
    }
    if (!lists.length) { return; }
    const targets = (l: List) => l.entries.filter((e): e is Target => typeof e !== 'string');
    // principals that a policy of another top-level stack lists through an export (that list stays): no moved policy
    const foreign = new Set<IConstruct>();
    const exported = group.flatMap(b => b.items.filter(i => i.section === 'Outputs' && typeof i.def.Export?.Name === 'string').map(i => ({ b, i })));
    for (const c of exported.length ? this.appStacks().filter(x => x !== this).flatMap(o => o.cdkStack.node.findAll()) : []) {
      if (!(c instanceof cdk.CfnResource) || c.cfnResourceType !== MANAGED_POLICY) { continue; }
      const text = JSON.stringify(cdk.Stack.of(c).resolve([(c as any).roles, (c as any).users, (c as any).groups]));
      for (const { b, i } of exported.filter(x => text.includes(JSON.stringify(x.i.def.Export.Name)))) {
        for (const t of Object.values(LISTS).map(type => b.principalOf(b.fold(i.def.Value), type))) { if (typeof t !== 'string') { foreign.add(t.it.el); } }
      }
    }
    const stays = new Map<List, string>();
    for (const l of lists) {
      const bad = l.entries.find(e => typeof e === 'string') as string | undefined;
      const token = targets(l).find(t => !Array.isArray(t.it.def.Properties?.ManagedPolicyArns ?? []));
      if (bad !== undefined || token) { stays.set(l, bad ?? `the ManagedPolicyArns of ${token!.it.lid} is one token`); }
    }
    // to a fixed point: principals of the lists that stay block other lists; then a cycle, with every other list moved
    for (let changed = true; changed;) {
      changed = false;
      const held = new Set([...stays.keys()].flatMap(l => targets(l).map(t => key(t.b, t.it.lid))));
      for (const l of lists.filter(x => !stays.has(x))) {
        const t = targets(l).find(x => held.has(key(x.b, x.it.lid)) || foreign.has(x.it.el));
        if (t) { stays.set(l, `${t.it.lid} is also attached by a policy list that stays${foreign.has(t.it.el) ? ' (in another stack)' : ''}`); changed = true; }
      }
      if (changed) { continue; }
      const moving = lists.filter(x => !stays.has(x));
      const reaches = this.policyReach(group, key, moving.map(l => ({ policy: key(l.b, l.it.lid), principals: targets(l).map(t => key(t.b, t.it.lid)), l })));
      const l = moving.find(x => targets(x).some(t => reaches(key(x.b, x.it.lid), key(t.b, t.it.lid))));
      if (l) { stays.set(l, `the policy refers to ${targets(l).find(t => reaches(key(l.b, l.it.lid), key(t.b, t.it.lid)))!.it.lid} (moving it would make a cycle)`); changed = true; }
    }
    const retained = (b: StackBridge, def: any) => this.opts.retainPolicy === 'forget'
      && ['Retain', 'RetainExceptOnCreate'].includes(def.DeletionPolicy !== undefined && def.DeletionPolicy !== 'Delete' ? def.DeletionPolicy : b.inheritedPolicy('DeletionPolicy') ?? '');
    const detach = (lid: string) => `destroying or replacing ${lid} fails with "Cannot delete a policy attached to entities" until it is detached by hand (CloudFormation detaches it)`;
    const cbd = new Set<Item>();
    for (const l of lists) {
      const { b, it, prop } = l;
      const report = b.report;
      for (const t of targets(l)) {
        if (retained(t.b, t.it.def) && !retained(b, it.def)) { report.losses.push(`${t.it.lid} is retained and ${it.lid} is not: destroy forgets ${t.it.lid} with ${it.lid} still attached, so ${detach(it.lid)}`); }
      }
      const reason = stays.get(l);
      if (reason !== undefined) {
        const bad = l.entries.some(e => typeof e === 'string');
        l.entries.forEach((e, i) => {
          if (typeof e === 'string') { report.losses.push(`${it.lid} ${prop}[${i}] stays on the policy: ${e}; ${detach(it.lid)}`); return; }
          const own = e.it.def.Properties?.ManagedPolicyArns !== undefined
            ? `; ${e.it.lid} lists ManagedPolicyArns, so every apply detaches ${it.lid} from it and the next attaches it again` : '';
          report.losses.push(`${it.lid} ${prop}[${i}] (${e.it.lid}) stays on the policy: ${bad ? `another entry of ${prop} cannot move` : reason}${own}; ${detach(it.lid)}`);
        });
        continue;
      }
      delete it.def.Properties[prop];
      for (const t of targets(l)) {
        // another stack of the module: the policy's own token (a cdktn value); the same stack: a Ref, seen by every closure
        const arn = t.b === b ? carrier({ t: 'ref', lid: it.lid, type: MANAGED_POLICY, attr: 'Ref' })
          : carrier({ t: 'tf', id: tfValues.push(b.attrToken(it.lid, MANAGED_POLICY, 'Ref')) - 1, kind: 'string' });
        const props = (t.it.def.Properties ??= {});
        const have: any[] = props.ManagedPolicyArns ?? [];
        if (!have.some(x => JSON.stringify(x) === JSON.stringify(arn))) { props.ManagedPolicyArns = [...have, arn]; }
        // the principal's update attaches the policy: what waits for the policy (DependsOn) waits for the principal too
        for (const x of b.items.filter(i => i.section === 'Resources' && (i.def.DependsOn ?? []).includes(it.lid))) {
          if (t.b === b) { x.def.DependsOn = [...new Set([...x.def.DependsOn, t.it.lid])]; continue; }
          t.b.pendingDeps.push({ lid: t.it.lid, made: () => b.handlesOf(x.lid), deps: [t.it.lid], where: `${x.el.node.path} (${x.lid})` });
        }
        report.warnings.push(`${it.lid} ${prop}: attached through the ManagedPolicyArns of ${t.it.lid} (Cloud Control's delete of a managed policy does not detach it, a ${LISTS[prop].slice(10).toLowerCase()}'s delete does)`);
      }
      if (!cbd.has(it) && it.def.Properties.ManagedPolicyName !== undefined) {
        report.warnings.push(`${it.lid} has a fixed ManagedPolicyName: create_before_destroy, so a replacement that keeps the name fails at create with EntityAlreadyExists, as it does in CloudFormation`);
      }
      cbd.add(it);
    }
    for (const b of group) {
      for (const it of b.items.filter(i => cbd.has(i))) {
        const res = b.resourceFor(it.el as cdk.CfnResource) as TerraformResource;
        res.lifecycle = { ...(res.lifecycle ?? {}), createBeforeDestroy: true };
      }
    }
  }

  /** a policy Roles/Users/Groups entry → the principal resource it names in this module, or why it is not one */
  private principalOf(e: any, type: string): { b: StackBridge; it: { el: cdk.CfnElement; lid: string; def: any } } | string {
    const n: any = isCarrier(e) ? e[CARRIER] : undefined;
    if (!n) { return typeof e === 'string' ? `${JSON.stringify(e)} is a name, not a resource of this module` : 'not a reference'; }
    if (n.t === 'param' && this.parentBridge && this.passedValue(n.lid) !== undefined) { return this.parentBridge.principalOf(this.parentBridge.fold(this.passedValue(n.lid)), type); }
    const child = n.t === 'ref' ? this.nestedByLid.get(n.lid) : undefined;
    if (child && n.attr.startsWith('Outputs.')) {
      const out = child.skipped ? undefined : child.items.find(i => i.section === 'Outputs' && i.lid === n.attr.slice('Outputs.'.length));
      return out ? child.principalOf(child.fold(out.def.Value), type) : `${n.lid}.${n.attr} is not emitted`;
    }
    if (n.t === 'ref' && n.attr === 'Ref' && !child) {
      const it = this.items.find(i => i.section === 'Resources' && i.lid === n.lid);
      if (!it || it.def.Type !== type) { return `a Ref to ${it?.def.Type ?? n.lid}`; }
      return this.absent.has(n.lid) ? `${n.lid} is removed by Condition ${this.absent.get(n.lid)}` : { b: this, it };
    }
    const why: Record<string, string> = { if: 'a deploy-time Fn::If', import: 'Fn::ImportValue (a principal of another stack)', sgo: 'Fn::GetStackOutput (a principal of another stack)', param: 'a parameter' };
    return why[n.t] ?? `a ${n.t} expression`;
  }

  /**
   * Reachability over the group's resources with the given lists moved (principal → policy instead of the reverse),
   * through references, DependsOn, nested parameters and outputs; a nested stack's Ref or DependsOn reaches all of it.
   */
  private policyReach(group: StackBridge[], key: (b: StackBridge, lid: string) => string, moved: Array<{ policy: string; principals: string[]; l: { b: StackBridge; it: any; prop: string } }>) {
    const edges = new Map<string, Set<string>>();
    const all = (c: StackBridge) => c.group.filter(x => !x.skipped).flatMap(x => x.items.filter(i => i.section === 'Resources').map(i => key(x, i.lid)));
    const walk = (b: StackBridge, v: any, out: Set<string>) => {
      if (Array.isArray(v)) { v.forEach(x => walk(b, x, out)); return; }
      if (!v || typeof v !== 'object') { return; }
      const n: any = isCarrier(v) ? v[CARRIER] : undefined;
      const child = n?.t === 'ref' ? b.nestedByLid.get(n.lid) : undefined;
      if (n?.t === 'ref' && !child) { out.add(key(b, n.lid)); }
      if (child && !child.skipped && n.attr.startsWith('Outputs.')) { walk(child, child.items.find(i => i.section === 'Outputs' && i.lid === n.attr.slice('Outputs.'.length))?.def.Value, out); }
      else if (child) { all(child).forEach(k => out.add(k)); }
      if (n?.t === 'param' && b.parentBridge) { walk(b.parentBridge, b.passedValue(n.lid), out); }
      Object.values(v).forEach(x => walk(b, x, out));
    };
    const asRefs = (deps: string[] | undefined) => (deps ?? []).map(d => carrier({ t: 'ref', lid: d, type: '', attr: 'Ref' }));
    for (const b of group) {
      for (const it of b.items.filter(i => i.section === 'Resources' && !b.absent.has(i.lid))) {
        const props = { ...it.def.Properties };
        for (const m of moved) { if (m.l.it === it) { delete props[m.l.prop]; } }
        const out = new Set<string>();
        walk(b, [props, asRefs(it.def.DependsOn)], out);
        for (let c = b; c.parentBridge; c = c.parentBridge) { walk(c.parentBridge, asRefs(c.nestedDef?.def.DependsOn), out); }
        edges.set(key(b, it.lid), out);
      }
    }
    for (const m of moved) { for (const p of m.principals) { edges.get(p)?.add(m.policy); } }
    return (from: string, to: string) => {
      const seen = new Set<string>();
      const queue = [...(edges.get(from) ?? [])];
      while (queue.length) {
        const k = queue.pop()!;
        if (k === to) { return true; }
        if (seen.has(k)) { continue; }
        seen.add(k);
        queue.push(...(edges.get(k) ?? []));
      }
      return false;
    };
  }

  /** the Terraform resources of a resource item of this stack (every resource of a flattened nested stack's) */
  private handlesOf(lid: string): TerraformResource[] {
    const child = this.nestedByLid.get(lid);
    if (child) { return child.allResources(); }
    const h = this.cc.get(this.l1ByLid.get(lid)!);
    return h instanceof TerraformResource ? [h] : h ? Object.values((h as Decomposed).children) : [];
  }

  // ---------------------------------------------------------------- signals (cfncompat RFC 008, signals.ts)

  /**
   * Before any resource renders: WaitConditionHandle/WaitCondition resources, and for every CreationPolicy.ResourceSignal
   * a handle and a wait, with the cfn-signal / cfn-init lines of this stack's user data rewritten to the handle URL and
   * an inlined metadata file. Lines are analysed once to find refusals; a refused target is an error, or with context
   * DROP_UNSUPPORTED_POLICIES_CONTEXT dropped as a loss (its lines stay as they were).
   */
  private prepareSignals() {
    const live = this.items.filter(i => i.section === 'Resources' && !this.absent.has(i.lid) && !this.folded.has(i.lid) && !this.nestedByLid.has(i.lid));
    const targets = new Map<string, { it: (typeof live)[number]; def: any; where: string }>();
    for (const it of live) {
      if (it.def.CreationPolicy === undefined || !(TARGET_TYPES.includes(it.def.Type) || it.def.Type === WAIT_CONDITION)) { continue; }
      const where = `${it.el.node.path} (${it.lid})`;
      const def = this.policyDef(it.def, where);
      if (def.CreationPolicy?.ResourceSignal !== undefined) { targets.set(it.lid, { it, def, where }); }
    }
    const waitTypes = live.filter(i => WAIT_CONDITION_TYPES[i.def.Type]);
    const holders = live.filter(i => USER_DATA_PATHS[i.def.Type]);
    const init = new Set(live.filter(i => i.def.Metadata?.['AWS::CloudFormation::Init'] !== undefined).map(i => i.lid));
    if (!targets.size && !waitTypes.length) { return; } // a stack without signals: user data untouched
    const where = (it: { el: cdk.CfnElement; lid: string }) => `${it.el.node.path} (${it.lid})`;
    const userData = (it: (typeof live)[number]) => USER_DATA_PATHS[it.def.Type].reduce((o: any, k) => o?.[k], it.def.Properties);

    // analysis pass: placeholder tokens, every problem and every signalled target
    const analyse = (isTarget: (lid: string) => boolean, real?: { url: (lid: string) => any; metadata: (lid: string) => { carrier: any; bytes: number; unknown: number } }) => {
      const problems: Problem[] = [];
      const signalled = new Map<string, string[]>();
      const results: Array<{ it: (typeof live)[number]; r: ReturnType<typeof rewriteUserData> }> = [];
      const ctx: RewriteContext = {
        isTarget, hasInit: lid => init.has(lid), stackName: this.stackNameLiteral,
        isThisStack: c => isCarrier(c) && c[CARRIER].t === 'pseudo' && ['AWS::StackName', 'AWS::StackId'].includes((c[CARRIER] as any).name),
        url: real?.url ?? (() => carrier({ t: 'null' })), metadata: real?.metadata ?? (() => ({ carrier: carrier({ t: 'null' }), bytes: 0, unknown: 0 })),
        measure: c => { const k = this.knownText(c); return { bytes: Buffer.byteLength(k.text, 'utf8'), unknown: k.unknown }; },
      };
      for (const it of holders) {
        const ud = userData(it);
        if (ud === undefined || !mentionsHelpers(ud)) { continue; }
        const parts = userDataParts(ud);
        const nested = parts?.some(p => typeof p !== 'string' && mentionsHelpers(p));
        if (!parts || nested) {
          // the resources its text names (--resource / -r): a named target can be dropped; naming none of ours is a note
          const named = [...new Set(stringsIn(ud).flatMap(s => [...s.matchAll(/(?:--resource|-r)(?:\s+|=)['"]?([A-Za-z0-9]+)/g)].map(m => m[1])))];
          const message = `[cdktn-bridge] ${where(it)}: user data names cfn-signal or cfn-init ${nested ? 'inside a nested value (MultipartUserData or another intrinsic)' : 'but is not Fn::Base64 over literal text or Fn::Join'}: the bridge rewrites only top-level shell lines, so those lines cannot be pointed at a cfncompat handle`;
          const hit = named.filter(isTarget);
          if (hit.length) { problems.push({ message, targets: hit }); } else if (named.length && !named.some(l => init.has(l))) {
            if (real) { this.report.warnings.push(`${message.replace('[cdktn-bridge] ', '')}; left unchanged: it names only ${named.join(', ')}, neither a signal target nor a resource with AWS::CloudFormation::Init metadata`); }
          } else { problems.push({ message, targets: [] }); }
          continue;
        }
        const r = rewriteUserData(parts, ctx, where(it));
        problems.push(...r.problems.map(p => ({ ...p, message: `[cdktn-bridge] ${p.message}` })));
        for (const n of r.notes) { if (real) { this.report.warnings.push(n); } }
        for (const lid of r.signalled) { signalled.set(lid, [...(signalled.get(lid) ?? []), it.lid]); }
        results.push({ it, r });
      }
      for (const [lid, t] of targets) {
        if (!isTarget(lid) || signalled.has(lid)) { continue; }
        problems.push({ message: `[cdktn-bridge] ${t.where}: CreationPolicy.ResourceSignal, but no cfn-signal --resource ${lid} line in the user data of an instance, launch template or launch configuration of this stack: `
          + `${WAIT_RESOURCE} would wait until its timeout (the handle URL that replaces CloudFormation's SignalResource is only reachable from rewritten user data)`, targets: [lid] });
      }
      return { problems, signalled, results };
    };
    const kept = new Set(targets.keys());
    const first = analyse(lid => kept.has(lid));
    const hard = first.problems.find(p => !p.targets.length);
    if (hard && !this.dropPolicies) { throw new Error(hard.message); }
    if (first.problems.length && !this.dropPolicies) {
      throw new Error(`${first.problems[0].message}. Context "${DROP_UNSUPPORTED_POLICIES_CONTEXT}": true drops the ResourceSignal as a recorded loss`);
    }
    // with the context, a line tied to no target stays as written (as without RFC 008); a target left with no rewritten line is dropped below
    for (const p of first.problems.filter(x => !x.targets.length)) {
      this.report.warnings.push(`${p.message.replace('[cdktn-bridge] ', '')}; left unchanged (context ${DROP_UNSUPPORTED_POLICIES_CONTEXT}): the line still addresses a CloudFormation stack that does not exist`);
    }
    for (const p of first.problems) {
      for (const lid of p.targets) {
        if (!kept.delete(lid)) { continue; }
        if (targets.get(lid)!.it.def.Type === WAIT_CONDITION) { throw new Error(p.message); } // a WaitCondition is nothing without its signals
        this.report.losses.push(`${lid} CreationPolicy.ResourceSignal dropped (context ${DROP_UNSUPPORTED_POLICIES_CONTEXT}; ${p.message.replace('[cdktn-bridge] ', '')}): `
          + 'nothing waits for cfn-signal; its cfn-init/cfn-signal lines still address a CloudFormation stack that does not exist');
      }
    }

    // handles and waits
    const bucket = () => signalBucketFor(this.root, this.synthesizer.options);
    const handleFor = (it: (typeof live)[number], id: string, name: string, generation?: string) => {
      const h = this.own(new CfncompatWaitConditionHandle(it.el, id, { bucket: bucket(), keyPrefix: `${this.stackNameLiteral}/${it.lid}/`, generation, expiresIn: HANDLE_EXPIRES_IN }));
      h.overrideLogicalId(this.tfName(name));
      return h;
    };
    for (const it of waitTypes.filter(i => i.def.Type === WAIT_HANDLE)) {
      if (Object.keys(it.def.Properties ?? {}).length) { throw new Error(`[cdktn-bridge] ${where(it)}: ${WAIT_HANDLE} takes no properties`); }
      if (it.def.CreationPolicy !== undefined) { throw new Error(`[cdktn-bridge] ${where(it)}: CreationPolicy is not a CloudFormation attribute of ${WAIT_HANDLE}`); }
      this.waitHandles.set(it.lid, handleFor(it, 'Cc', it.lid));
    }
    const holdersOf = new Map(first.signalled);
    for (const lid of kept) {
      const t = targets.get(lid)!;
      const isWait = t.def.Type === WAIT_CONDITION;
      const handle = handleFor(t.it, isWait ? 'CcHandle' : 'CcSignalHandle', `${lid}_${isWait ? 'Handle' : 'SignalHandle'}`, isWait ? undefined : this.generation(t, holdersOf.get(lid) ?? []));
      this.waitHandles.set(isWait ? `${lid}#implicit` : lid, handle);
    }
    for (const it of waitTypes.filter(i => i.def.Type === WAIT_CONDITION)) { this.waitConditions.set(it.lid, this.waitCondition(it, targets.get(it.lid)?.def)); }
    for (const lid of kept) {
      const t = targets.get(lid)!;
      if (t.def.Type === WAIT_CONDITION) { continue; }
      const handle = this.waitHandles.get(lid)!;
      const rs = t.def.CreationPolicy.ResourceSignal;
      const pct = t.def.CreationPolicy.AutoScalingCreationPolicy?.MinSuccessfulInstancesPercent;
      const wait = this.own(new CfncompatWaitCondition(t.it.el, 'CcSignal', {
        handleId: handle.handleId,
        signalCount: this.signalCount(rs.Count, `${t.where}: CreationPolicy.ResourceSignal.Count`),
        timeout: timeoutSeconds(this.constOrRaw(rs.Timeout ?? 'PT5M'), `${t.where}: CreationPolicy.ResourceSignal.Timeout`, true),
        target: { type: t.def.Type, id: this.attrToken(lid, t.def.Type, 'Ref'), min_successful_instances_percent: pct === undefined ? undefined : this.policyNumber(pct, `${t.where}: CreationPolicy.AutoScalingCreationPolicy.MinSuccessfulInstancesPercent`) },
      }));
      wait.overrideLogicalId(this.tfName(`${lid}_Signal`));
      const inputs = this.inputsClosure([t.def.Properties, ...(t.def.DependsOn ?? []).map((d: string) => ({ [CARRIER]: { t: 'ref', lid: d, type: '', attr: 'Ref' } }))]);
      inputs.add(lid);
      this.signalWaits.set(lid, { handle, res: wait, inputs });
      const via = (holdersOf.get(lid) ?? []).join(', ');
      this.report.losses.push(`${lid} CreationPolicy.ResourceSignal approximated: ${WAIT_RESOURCE}.${wait.friendlyUniqueId} waits for cfn-signal at the handle URL (user data of ${via}); `
        + 'a FAILURE or timeout fails the apply but leaves the target (no rollback), a re-apply counts signals already sent since its launch, the instance needs a route to S3, '
        + `and ${URL_RENEWAL_LOSS} (cfncompat RFC 008 §6)`
        + (pct !== undefined ? '; MinSuccessfulInstancesPercent: rounding and the tolerance of FAILURE signals are cfncompat\'s reading, not verified on AWS' : '')
        + (t.def.UpdatePolicy?.AutoScalingReplacingUpdate?.WillReplace === true ? '; a ReplacingUpdate replacement re-creates the wait (the new group has a new name) but keeps the handle: no createOnly property of the group changes, '
          + 'and a generation from its launch configuration or template would be a cycle (they hold the URL). So from 7 days minus the timeout after the handle was created, a replacement fails the URL-expiry pre-check with the old group deposed, until the handle is replaced' : ''));
    }
    if (!this.waitHandles.size) { return; }
    this.root.pinCfncompat(SIGNALS_CFNCOMPAT_VERSION);

    // rewrite pass with the real tokens; a token for each handle URL and each inlined metadata file
    const metaTokens = new Map<string, { carrier: any; bytes: number; unknown: number }>();
    const second = analyse(lid => kept.has(lid), {
      url: lid => carrier({ t: 'tf', id: tfValues.push(this.waitHandles.get(targets.get(lid)!.def.Type === WAIT_CONDITION ? `${lid}#implicit` : lid)!.url) - 1, kind: 'string' }),
      metadata: lid => {
        const have = metaTokens.get(lid);
        if (have) { return have; }
        const m = this.items.find(i => i.section === 'Resources' && i.lid === lid)!.def.Metadata;
        const doc = Object.fromEntries(INIT_KEYS.filter(k => m[k] !== undefined).map(k => [k, m[k]]));
        const made = { carrier: carrier({ t: 'tf', id: tfValues.push(Fn.jsonencode(new HclExpr(exprData(this.val(doc))) as any)) - 1, kind: 'string' }), ...this.jsonBytes(doc) };
        metaTokens.set(lid, made);
        return made;
      },
    });
    for (const { it, r } of second.results) {
      if (!r.parts) { continue; }
      for (const lid of r.inlined) { this.inlinedInit.set(lid, [...new Set([...(this.inlinedInit.get(lid) ?? []), it.lid])]); }
      const unknown = r.unknown ? ` plus ${r.unknown} value(s) known only at deploy` : '';
      if (r.bytes > USER_DATA_LIMIT) {
        throw new Error(`[cdktn-bridge] ${where(it)}: user data of ${it.lid} would be ${r.bytes} bytes${unknown} after the rewrite (limit ${USER_DATA_LIMIT} bytes, EC2's user-data limit before base64; `
          + `${r.inlined.length ? `inlined AWS::CloudFormation::Init metadata of ${r.inlined.join(', ')}` : 'no metadata inlined'}, ${URL_BUDGET} bytes counted per handle URL). `
          + 'cfn-init metadata is inlined only (no S3-hosted metadata in v1): reduce the metadata (an InitSource or S3 asset instead of inline file content)');
      }
      if (r.unknown && r.bytes > USER_DATA_LIMIT - 1024) { this.report.warnings.push(`${where(it)}: user data of ${it.lid} is ${r.bytes} bytes after the rewrite${unknown}: within 1 KB of EC2's ${USER_DATA_LIMIT}-byte limit`); }
      (this.report.userDataBytes ??= {})[it.lid] = r.bytes;
      if (r.unknown) { (this.report.userDataUnknown ??= {})[it.lid] = r.unknown; }
      const path = USER_DATA_PATHS[it.def.Type];
      const props = structuredCloneShallow(it.def.Properties, path, userDataFrom(userData(it), r.parts));
      it.def = { ...it.def, Properties: props };
    }
  }

  /** a WaitCondition: Handle (a Ref to a handle of this stack), Count and Timeout; or a CreationPolicy with its implicit handle */
  private waitCondition(it: { el: cdk.CfnElement; lid: string; def: any }, policyDef?: any): CfncompatWaitCondition {
    const at = `${it.el.node.path} (${it.lid})`;
    const p = it.def.Properties ?? {};
    for (const k of Object.keys(p)) { if (!['Handle', 'Count', 'Timeout'].includes(k)) { throw new Error(`[cdktn-bridge] ${at}: ${k} is not an ${WAIT_CONDITION} property`); } }
    let cfg: { handleId: string; signalCount?: any; timeout: number };
    if (policyDef) {
      if (p.Handle !== undefined || p.Timeout !== undefined) { throw new Error(`[cdktn-bridge] ${at}: ${WAIT_CONDITION} with both a CreationPolicy and Handle/Timeout: CloudFormation uses the CreationPolicy, the bridge does not choose one`); }
      const rs = policyDef.CreationPolicy.ResourceSignal;
      const handle = this.waitHandles.get(`${it.lid}#implicit`);
      if (!handle) { throw new Error(`[cdktn-bridge] ${at}: ${WAIT_CONDITION} with a CreationPolicy was not prepared`); }
      cfg = { handleId: handle.handleId, signalCount: this.signalCount(rs.Count, `${at}: CreationPolicy.ResourceSignal.Count`), timeout: timeoutSeconds(this.constOrRaw(rs.Timeout ?? 'PT5M'), `${at}: CreationPolicy.ResourceSignal.Timeout`, true) };
    } else {
      const h = isCarrier(p.Handle) ? p.Handle[CARRIER] as any : undefined;
      const handle = h?.t === 'ref' && h.type === WAIT_HANDLE && h.attr === 'Ref' ? this.waitHandles.get(h.lid) : undefined;
      if (!handle) { throw new Error(`[cdktn-bridge] ${at}: Handle is not a Ref to a ${WAIT_HANDLE} of this stack (${JSON.stringify(p.Handle)?.slice(0, 120)}): cfncompat_wait_condition needs that handle's id`); }
      if (p.Timeout === undefined) { throw new Error(`[cdktn-bridge] ${at}: ${WAIT_CONDITION} without Timeout or a CreationPolicy (CloudFormation requires one)`); }
      cfg = { handleId: handle.handleId, signalCount: this.signalCount(p.Count, `${at}: Count`), timeout: timeoutSeconds(this.constOrRaw(p.Timeout), `${at}: Timeout`, false) };
    }
    const w = this.own(new CfncompatWaitCondition(it.el, 'Cc', cfg));
    w.overrideLogicalId(this.tfName(it.lid));
    return w;
  }

  /**
   * Bytes of a document as Terraform's jsonencode writes it (Go's encoding/json: <, >, & and U+2028/9 escaped). A
   * carrier counts its text known at synth (knownText); each deploy-time piece counts 0 bytes and one `unknown`.
   */
  private jsonBytes(doc: any): { bytes: number; unknown: number } {
    let unknown = 0;
    const fill = (v: any): any => {
      if (Array.isArray(v)) { return v.map(fill); }
      if (!v || typeof v !== 'object') { return v; }
      if (!isCarrier(v)) { return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])); }
      const c = this.constOf(v);
      if (c.c && c.v !== null && typeof c.v === 'object') { return fill(c.v); }
      const k = this.knownText(v);
      unknown += k.unknown;
      return k.text;
    };
    const text = JSON.stringify(fill(doc)).replace(/[<>&\u2028\u2029]/g, ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
    return { bytes: Buffer.byteLength(text, 'utf8'), unknown };
  }

  /** a value's text known at synth: literal pieces of joins, concats and Fn::Sub, constants; each deploy-time piece is '' and one `unknown` */
  private knownText(v: any): { text: string; unknown: number } {
    if (typeof v === 'string') { return { text: v, unknown: 0 }; }
    if (typeof v === 'number' || typeof v === 'boolean') { return { text: String(v), unknown: 0 }; }
    const c = this.constOf(v);
    if (c.c && c.v === undefined) { return { text: '', unknown: 0 }; }
    if (c.c && ['string', 'number', 'boolean'].includes(typeof c.v)) { return { text: String(c.v), unknown: 0 }; }
    const n = isCarrier(v) ? v[CARRIER] as any : undefined;
    const seq = (xs: any[], sep: string) => { const ks = xs.map(x => this.knownText(x)); return { text: ks.map(k => k.text).join(sep), unknown: ks.reduce((a, k) => a + k.unknown, 0) }; };
    if (n?.t === 'concat') { return seq(n.parts, ''); }
    if (n?.t === 'join' && Array.isArray(n.values) && typeof n.delim === 'string') { return seq(n.values.filter((x: any) => !(isCarrier(x) && x[CARRIER].t === 'null')), n.delim); }
    if (n?.t === 'sub' && typeof n.body === 'string') {
      let unknown = 0;
      const text = n.body.replace(/\$\{(!?)([^}]*)\}/g, (_m: string, bang: string, name: string) => {
        if (bang) { return `\${${name}}`; }
        const x = n.vars?.[name] !== undefined ? this.knownText(n.vars[name]) : name.startsWith('AWS::') ? this.knownText(carrier({ t: 'pseudo', name })) : { text: '', unknown: 1 };
        unknown += x.unknown;
        return x.text;
      });
      return { text, unknown };
    }
    return { text: '', unknown: 1 };
  }

  /** Count: undefined (the provider's default 1), an integer >= 1 at synth, or a deploy-time value */
  private signalCount(v: any, at: string): any {
    if (v === undefined) { return undefined; }
    const n = this.policyNumber(v, at);
    if (typeof n === 'number' && n < 1) { throw new Error(`[cdktn-bridge] ${at} is ${n}: CloudFormation and cfncompat_wait_condition need at least 1`); }
    return n;
  }

  /** a value known at synth, else the raw value (the caller's own check names it) */
  private constOrRaw(v: any): any { const c = this.constOf(v); return c.c ? c.v : v; }

  /**
   * The handle's generation: a hash of the target's createOnly property values in the template, so the handle (and its
   * URL) is replaced exactly when the target is. A property whose value depends on a resource holding the handle URL in
   * its user data would make a cycle: left out, with a warning.
   */
  private generation(t: { def: any; where: string }, holders: string[]): string | undefined {
    const props = t.def.Properties ?? {};
    const keys = (CREATE_ONLY[t.def.Type] ?? []).filter(k => props[k] !== undefined && !(isCarrier(props[k]) && props[k][CARRIER].t === 'null'));
    const safe = keys.filter(k => {
      const cyc = holders.find(h => this.inputsClosure([props[k]]).has(h));
      if (cyc) {
        this.report.losses.push(`${t.where}: ${k} left out of the signal handle's generation: it depends on ${cyc}, whose user data holds the handle URL (a cycle). `
          + `A change of ${k} replaces the target and re-creates the wait but not the handle: from 7 days minus the timeout after the handle was created, that fails the URL-expiry pre-check until the handle is replaced`);
      }
      return !cyc;
    });
    if (!safe.length) { return undefined; }
    return Fn.sha256(Fn.jsonencode(new HclExpr(exprData(this.val(Object.fromEntries(safe.map(k => [k, props[k]]))))) as any));
  }

  /** Ref / GetAtt of a WaitConditionHandle (Ref = the URL) or WaitCondition (GetAtt Data) */
  private waitAttr(lid: string, type: string, attr: string): any {
    if (this.absent.has(lid)) { throw new Error(`[cdktn-bridge] reference to ${lid}.${attr}, which Condition ${this.absent.get(lid)} removes at synth (CloudFormation rejects it too)`); }
    if (type === WAIT_HANDLE && attr === 'Ref') {
      const h = this.waitHandles.get(lid);
      if (!h) { throw new Error(`[cdktn-bridge] reference to ${lid}.Ref: ${WAIT_HANDLE} not prepared (a handle of another stack?)`); }
      return h.url;
    }
    if (type === WAIT_CONDITION && attr === 'Data') {
      const w = this.waitConditions.get(lid);
      if (!w) { throw new Error(`[cdktn-bridge] reference to ${lid}.Data: ${WAIT_CONDITION} not prepared (a wait condition of another stack?)`); }
      return w.data;
    }
    throw new Error(`[cdktn-bridge] reference to ${lid}.${attr}: ${type} maps only ${type === WAIT_HANDLE ? 'Ref (the handle URL)' : 'GetAtt Data'} (cfncompat RFC 008)`);
  }

  /**
   * Resources that refer to a signalled instance or group wait for its signals, as in CloudFormation (DependsOn:
   * addressesOf). A flattened nested stack is one resource there: every resource of a nested stack whose Parameters
   * refer to the target waits, and a reference to a nested stack's output waits for every signal inside it.
   */
  private waitForSignals() {
    for (const it of this.items) {
      if (it.section !== 'Resources' || this.absent.has(it.lid) || this.folded.has(it.lid)) { continue; }
      const waits = this.signalWaitsOf([it.def.Properties, it.def.Metadata], it.lid);
      if (!waits.length) { continue; }
      const nested = this.nestedByLid.get(it.lid);
      const h = this.cc.get(it.el);
      const rs = nested ? nested.allResources() : h instanceof TerraformResource ? [h] : h ? Object.values((h as Decomposed).children) : [];
      for (const r of rs) { r.dependsOn = [...new Set([...(r.dependsOn ?? []), ...waits.map(w => dependable(w))])]; }
    }
  }

  /** the signal waits a value of this stack waits for: signalled resources it refers to (unless `from` is an input of one), and every wait in a nested stack it reads */
  private signalWaitsOf(roots: any[], from?: string): CfncompatWaitCondition[] {
    const refs = refsIn(roots);
    const own = [...this.signalWaits].filter(([g, w]) => refs.has(g) && !(from !== undefined && w.inputs.has(from))).map(([, w]) => w.res);
    const inNested = [...refs].flatMap(l => { const n = this.nestedByLid.get(l); return n && l !== from && !this.absent.has(l) ? n.allSignalWaits() : []; });
    return [...new Set([...own, ...inNested])];
  }

  /** the signal waits of this (nested) stack and its nested stacks */
  private allSignalWaits(): CfncompatWaitCondition[] {
    if (this.skipped) { return []; }
    return [...[...this.signalWaits.values()].map(w => w.res), ...this.children.flatMap(c => c.allSignalWaits())];
  }

  /** pins the cfncompat version a policy or signal resource needs in this (top-level) stack (all 0.4.0 today) */
  public pinCfncompat(version: string) {
    if (this.synthesizer.options.cfncompatVersion) { return; }
    const rank = [UPDATE_POLICY_CFNCOMPAT_VERSION, SIGNALS_CFNCOMPAT_VERSION];
    if (this.cfncompatPin && rank.indexOf(this.cfncompatPin) >= rank.indexOf(version)) { return; }
    this.cfncompatPin = version;
    this.tfStack.addOverride('terraform.required_providers.cfncompat.version', version);
  }

  /** a scheduled action in another top-level stack targets group `lid` of this stack (applied now, or when the group materializes) */
  public noteForeignAction(lid: string, label: string) {
    this.foreignActions.set(lid, [...(this.foreignActions.get(lid) ?? []), label]);
    this.scheduledSizes(lid, [label]);
  }

  /** AWS::AutoScaling::ScheduledAction: a group of another top-level stack that it targets is told (noteForeignAction) */
  private scheduledActionTargets(it: { el: cdk.CfnElement; lid: string; def: any }) {
    for (const t of this.groupsNamedBy(it.def.Properties?.AutoScalingGroupName)) {
      if (t.b.root === this.root) { continue; } // same module: found by the group (applyPolicies)
      t.b.noteForeignAction(t.lid, `${it.lid} (stack ${this.root.cdkStack.node.path})`);
      this.report.warnings.push(`ScheduledAction ${it.lid} targets Auto Scaling group ${t.lid} of stack ${t.b.root.cdkStack.node.path}: `
        + 'that stack records it (ignore_changes on the group sizes when its UpdatePolicy keeps them)');
    }
  }

  /**
   * The Auto Scaling groups a value names (an AutoScalingGroupName or an ARN built from it): a Ref to a group of this
   * stack, a nested stack's parameter traced to the value its parent passes, a nested stack's output traced to the
   * child's value, an imported export traced to its producer's output, or a literal name equal to a group's own
   * literal AutoScalingGroupName in this account and region. Both branches of a deploy-time Fn::If count.
   */
  private groupsNamedBy(v: any, depth = 0): Array<{ b: StackBridge; lid: string }> {
    const out: Array<{ b: StackBridge; lid: string }> = [];
    if (v === undefined || depth > 20) { return out; }
    const walk = (x: any) => {
      if (Array.isArray(x)) { x.forEach(walk); return; }
      if (!x || typeof x !== 'object') { return; }
      if (!isCarrier(x)) { Object.values(x).forEach(walk); return; }
      const n = x[CARRIER] as any;
      if (n.t === 'ref' && n.type === ASG_TYPE && !this.absent.has(n.lid)) { out.push({ b: this, lid: n.lid }); }
      if (n.t === 'ref' && n.type === CFN_STACK && n.attr.startsWith('Outputs.') && this.nestedByLid.has(n.lid)) {
        const child = this.nestedByLid.get(n.lid)!;
        const o = child.items.find(i => i.section === 'Outputs' && i.lid === n.attr.slice('Outputs.'.length));
        if (o) { out.push(...child.groupsNamedBy(o.def.Value, depth + 1)); }
      }
      if (n.t === 'param' && this.parentBridge) { out.push(...this.parentBridge.groupsNamedBy(this.passedValue(n.lid), depth + 1)); }
      if (n.t === 'import') {
        const nm = this.nameConst(n.name);
        let e: OutputEntry | undefined;
        try { e = nm.c && typeof nm.v === 'string' ? this.findExport(nm.v) : undefined; } catch { e = undefined; } // its error is raised where the value renders
        const def = e && e.owner.cdkStack.resolve(cdk.SynthesisBackendSupportBeta1.templateFragment(e.el)).Outputs?.[e.lid];
        if (e && def) { out.push(...e.owner.groupsNamedBy(def.Value, depth + 1)); }
      }
      Object.values(n).forEach(walk);
    };
    walk(v);
    if (!out.length) {
      let c: Const = NO;
      try { c = this.constOf(v); } catch { c = NO; }
      if (c.c && typeof c.v === 'string') { out.push(...this.groupsByLiteralName(c.v)); }
    }
    return out;
  }

  /** groups whose AutoScalingGroupName is the literal `name`, in the stacks (and nested stacks) of this account and region */
  private groupsByLiteralName(name: string): Array<{ b: StackBridge; lid: string }> {
    const out: Array<{ b: StackBridge; lid: string }> = [];
    for (const b of this.stacksIn(this.envScope).flatMap(r => r.group)) {
      for (const el of b.cdkStack.node.findAll()) {
        if (!(el instanceof cdk.CfnResource) || el.cfnResourceType !== ASG_TYPE || cdk.Stack.of(el) !== b.cdkStack) { continue; }
        const frag = b.cdkStack.resolve(cdk.SynthesisBackendSupportBeta1.templateFragment(el)).Resources ?? {};
        for (const [lid, d] of Object.entries<any>(frag)) { if (d?.Properties?.AutoScalingGroupName === name && !b.absent.has(lid)) { out.push({ b, lid }); } }
      }
    }
    return out;
  }

  /**
   * A replacement-trigger value: the CloudFormation property rendered for terraform_data in identity mode (attrToken
   * → identityToken). A trigger must change at plan exactly when CloudFormation would see the property change, so it
   * holds only what is known at plan: literal text, parameters, pseudo parameters, data sources and other stacks'
   * outputs by value; a resource of this module by its `id` (awscc plans every computed attribute from state, so `id` is
   * unknown only when the resource is created or replaced); a custom resource by the text of the reference; a launch
   * template version by the template's own data rendered the same way, with its `id`. docs/update-policy.md, "ReplacingUpdate trigger"
   * lists what this misses and what it over-triggers.
   */
  private triggerValue(v: any): any {
    const was = identityRefs;
    identityRefs = true;
    try {
      const x = this.val(v);
      return containsIf(x) ? exprToken(exprData(x)) : strings(x, cfnText);
    } finally { identityRefs = was; }
  }

  /** a reference inside a replacement trigger (triggerValue): what identifies the referenced resource; undefined: its value */
  private identityToken(lid: string, cfnType: string, attr: string, kind?: Kind): any {
    if (isCustomType(cfnType)) { return `${cfnType} ${this.prefix}${lid}.${attr}`; } // the handler's outputs are unknown on every update: text, never a trigger
    const e = entryOf(cfnType);
    if (e.state !== 'generated') { return undefined; }
    const res = this.resourceFor((this.l1ByLid.get(lid) ?? this.findL1(lid)) as cdk.CfnResource) as TerraformResource;
    if (cfnType === 'AWS::EC2::LaunchTemplate' && (attr === 'LatestVersionNumber' || attr === 'DefaultVersionNumber')) {
      // the version number is planned from state (stale at plan): the template's data stands for it
      const data = this.items.find(i => i.section === 'Resources' && i.lid === lid)?.def.Properties?.LaunchTemplateData;
      return Fn.sha256(Fn.jsonencode(new HclExpr(exprData(this.val({ id: res.getStringAttribute('id'), data: data ?? null }))) as any));
    }
    if (kind === 'list' || kind === 'number') { return undefined; } // a computed list/number keeps its value (known at plan unless replaced)
    return res.getStringAttribute('id');
  }

  /** DependsOn target → the TerraformResource objects it became; a rolled group adds its roll unless `from` is an input of it */
  private addressesOf(lid: string, where: string, from: string): TerraformResource[] {
    const nested = this.nestedByLid.get(lid);
    if (nested) { return nested.allResources(); } // DependsOn a nested stack: on every resource it holds
    if (this.folded.has(lid)) { return []; } // a folded CfnJson: its value is in place, nothing to wait for
    const l1 = this.l1ByLid.get(lid);
    const h = l1 && this.cc.get(l1);
    if (h instanceof TerraformResource) {
      const roll = this.rolls.get(lid);
      const sig = this.signalWaits.get(lid);
      return [h, ...(roll && !roll.inputs.has(from) ? [roll.res] : []), ...(sig && !sig.inputs.has(from) ? [sig.res] : [])];
    }
    if (h) { return Object.values((h as Decomposed).children); }
    if (l1 && cdk.CfnResource.isCfnResource(l1)) { return [this.resourceFor(l1) as TerraformResource]; } // not yet hydrated
    throw new Error(`[cdktn-bridge] ${where}: DependsOn ${lid} is not a materialized resource`);
  }

  /**
   * Fill a Cc instance from the CFN Properties: carriers become cdktn tokens, literal text stays raw (fromCfn
   * escapes it), then one `hydrateFromCfn` call (loss-free or CfnShapeError).
   */
  private hydrate(res: TerraformResource, bag: any, where: string) {
    const K = res.constructor as any;
    try {
      let cfn = this.val(bag);
      cfn = typedIfs(cfnShapeOf(K), cfn); // deploy-time Fn::If → expression tokens the runtime passes through
      hydrateFromCfn(res, cfn);
    } catch (err) {
      if (err instanceof CfnShapeError) { throw new Error(`[cdktn-bridge] ${where}: ${err.resourceType} (${K.name}) property ${err.path || '<root>'}: ${err.reason}`); }
      throw err;
    }
  }

  /**
   * Render one element with this stack's tags set on its aws-cdk tag manager, which picks the property and format
   * (CloudFormation copies stack tags onto resources; aws-cdk only writes them to the manifest). They sit below every
   * tag of the resource's own and are taken off again after the render, so the construct tree is left as it was.
   */
  private withStackTags(el: cdk.CfnElement, tags: Record<string, string>, render: () => any): any {
    if (!cdk.CfnResource.isCfnResource(el) || this.children.some(c => c.cdkStack.nestedStackResource === el) || !Object.keys(tags).length) { return render(); }
    const tm = cdk.TagManager.of(el);
    // a generated L1 without a tag manager is a type aws-cdk's spec marks untaggable, which CloudFormation does not tag either
    if (!tm) { return (el.constructor as any).CFN_RESOURCE_TYPE_NAME === undefined ? this.rawWithStackTags(el, tags, render()) : render(); }
    const had = tm.tagValues();
    const added = Object.keys(tags).filter(k => !(k in had));
    for (const k of added) { tm.setTag(k, tags[k], STACK_TAG_PRIORITY, true); }
    const set = tm.tagValues();
    const applied = added.filter(k => set[k] === tags[k]); // a key the resource removed stays removed
    try {
      const frag = render();
      const prop = tm.tagPropertyName.charAt(0).toUpperCase() + tm.tagPropertyName.slice(1);
      for (const [lid, def] of Object.entries<any>(frag.Resources ?? {})) {
        const v = def?.Properties?.[prop];
        const keys = new Set(Array.isArray(v) ? v.map((t: any) => t?.Key) : v && typeof v === 'object' ? Object.keys(v) : []);
        const lost = applied.filter(k => !keys.has(k));
        // an addPropertyOverride on the tag property replaces what the tag manager rendered
        if (lost.length) { this.report.losses.push(`${el.node.path} (${lid}): stack tags ${lost.join(', ')} not applied (${prop} is overridden)`); }
        assertNoDynamicClash(`${el.node.path} (${lid})`, v, applied);
      }
      return frag;
    } catch (err: any) {
      if (applied.length && String(err?.message).includes('Cannot combine literal tags')) {
        throw new Error(`[cdktn-bridge] ${el.node.path}: its tags are a single token or Fn::If, cannot add the stack tags ${applied.join(', ')}`);
      }
      throw err;
    } finally {
      for (const k of added) { tm.removeTag(k, STACK_TAG_PRIORITY); }
    }
  }

  /**
   * A raw CfnResource has no tag manager: the bridge builds one over the resolved tag property its awscc binding names
   * (one property ending in Tags), so aws-cdk still merges and formats. Values that are not literal text (references)
   * pass through as placeholders; items that are not literal stay dynamic, as on an L1.
   */
  private rawWithStackTags(el: cdk.CfnResource, tags: Record<string, string>, frag: any): any {
    const cands = rawTagProperties(el.cfnResourceType);
    if (!cands.length) { return frag; }
    for (const [lid, def] of Object.entries<any>(frag.Resources ?? {})) {
      const where = `${el.node.path} (${lid})`;
      if (cands.length > 1) { this.report.losses.push(`${where}: stack tags not applied (no aws-cdk tag manager; awscc takes ${cands.map(c => c.name).join(', ')})`); continue; }
      const { name, type } = cands[0];
      const props = def.Properties ?? {};
      const cur = props[name];
      const list = type !== cdk.TagType.MAP;
      if (cur !== undefined && (isCarrier(cur) || (list ? !Array.isArray(cur) : typeof cur !== 'object' || Array.isArray(cur)))) {
        if (typeof cur === 'string' && !list) { this.report.losses.push(`${where}: stack tags not applied (${name} is JSON text)`); continue; }
        throw new Error(`[cdktn-bridge] ${where}: its tags are a single token or Fn::If, cannot add the stack tags ${Object.keys(tags).join(', ')}`);
      }
      const held: any[] = [];
      const hold = (v: any) => (typeof v === 'string' ? v : `\u0000cdktn-tag-${held.push(v) - 1}\u0000`);
      const unhold = (v: any) => { const m = /^\u0000cdktn-tag-(\d+)\u0000$/.exec(v); return m ? held[Number(m[1])] : v; };
      const asg = type === cdk.TagType.AUTOSCALING_GROUP;
      const literal = (t: any) => t !== null && typeof t === 'object' && !isCarrier(t) && typeof t.Key === 'string' && t.Value !== undefined
        && (!asg || [true, false, 'true', 'false'].includes(t.PropagateAtLaunch));
      // the formatters read and write aws-cdk casing (key/value/propagateAtLaunch); CloudFormation's is Key/Value/PropagateAtLaunch
      const initial = cur === undefined ? undefined : list
        ? cur.map((t: any) => (literal(t) ? { key: t.Key, value: hold(t.Value), ...(asg ? { propagateAtLaunch: cfnTrue(t.PropagateAtLaunch) } : {}) } : t))
        : Object.fromEntries(Object.entries(cur).map(([k, v]) => [k, hold(v)]));
      const tm = new cdk.TagManager(type, el.cfnResourceType, initial, { tagPropertyName: name });
      for (const [k, v] of Object.entries(tags)) { tm.setTag(k, v, STACK_TAG_PRIORITY, true); }
      const out = tm.renderTags() ?? (list ? [] : {});
      props[name] = list
        ? out.map((t: any) => (typeof t?.key === 'string' ? { Key: t.key, Value: unhold(t.value), ...(asg ? { PropagateAtLaunch: t.propagateAtLaunch } : {}) } : t))
        : Object.fromEntries(Object.entries(out).map(([k, v]) => [k, unhold(v)]));
      def.Properties = props;
      const own = new Set(cur === undefined ? [] : list ? cur.filter(literal).map((t: any) => t.Key) : Object.keys(cur));
      assertNoDynamicClash(where, props[name], Object.keys(tags).filter(k => !own.has(k)));
    }
    return frag;
  }

  /** IAM::Policy-style decomposition: one for_each resource per target type, static keys = principal labels */
  private decompose(l1: cdk.CfnResource, lid: string, e: Override, bag: any, where: string): Record<string, TerraformResource> {
    if (e.kind !== 'decompose') { throw new Error(`[cdktn-bridge] ${where}: override kind ${e.kind} not handled`); }
    for (const k of Object.keys(bag)) {
      if (!e.copiedProperties.includes(k) && !e.targets.some(t => t.property === k)) {
        throw new Error(`[cdktn-bridge] ${where}: ${k} is neither a principal list nor a copied property of decomposed ${l1.cfnResourceType}`);
      }
    }
    const out: Record<string, TerraformResource> = {};
    for (const t of e.targets) {
      const principals = bag[t.property];
      if (principals === undefined) { continue; }
      if (!Array.isArray(principals)) { throw new Error(`[cdktn-bridge] ${where}: ${t.property} is a list token; for_each needs static keys`); }
      const child = generated(t.childCfnType);
      const principalCfnKey = Object.entries(child.properties).find(([, tk]) => tk === t.principalKey)?.[0];
      if (!principalCfnKey) { throw new Error(`[cdktn-bridge] ${t.childCfnType} has no CFN property for ${t.principalKey}`); }
      const map: Record<string, any> = {};
      for (const pr of principals) {
        if (containsIf(this.val(pr))) { throw new Error(`[cdktn-bridge] ${where}: a deploy-time Fn::If in ${t.property}; for_each needs static keys`); }
        const n = isCarrier(pr) ? pr[CARRIER] : undefined;
        const label = n?.t === 'ref' ? n.lid : typeof pr === 'string' ? pr.replace(/[^A-Za-z0-9_-]/g, '') : shortHash(JSON.stringify(pr));
        if (label in map) { throw new Error(`[cdktn-bridge] ${where}: duplicate principal label ${label}`); }
        map[label] = cfnText(this.str(pr)); // the for_each map is a template position
      }
      const it = TerraformIterator.fromMap(map);
      const K = ccClass(child);
      const res: TerraformResource = this.own(new K(l1, `Cc${t.property}`, { forEach: it }));
      res.overrideLogicalId(this.tfName(`${lid}_${t.property}`));
      const cbag: any = {};
      for (const cp of e.copiedProperties) { if (bag[cp] !== undefined) { cbag[cp] = bag[cp]; } }
      this.hydrate(res, cbag, `${where}[${t.property}]`);
      (res as any)[camel(t.principalKey)] = it.value;
      out[t.property] = res;
    }
    return out;
  }

  /**
   * CFN custom resource → cfncompat_custom_resource. ServiceToken/ServiceTimeout are resource arguments; every
   * other property goes to resource_properties with CloudFormation's delivery semantics: scalar leaves become
   * strings (CFN sends `Managed: false` as "false", `TTL: 60` as "60"). StackId is cfncompat's deterministic
   * pseudo stack_id (stable across applies), the response bucket is lazily created per stack.
   */
  private customResource(l1: cdk.CfnResource, lid: string, type: string, bag: any, where: string): TerraformResource {
    const { ServiceToken, ServiceTimeout, ...rest } = bag;
    if (ServiceToken === undefined) { throw new Error(`[cdktn-bridge] ${where}: custom resource without ServiceToken`); }
    const cr = this.resourceFor(l1) as CfncompatCustomResource;
    cr.overrideLogicalId(this.tfName(lid));
    cr.serviceToken = cfnText(this.str(ServiceToken));
    cr.resourceType = type;
    cr.logicalResourceId = lid;
    cr.stackId = this.pseudoToken('AWS::StackId');
    cr.responseBucket = responseBucketFor(this.root, this.synthesizer.options);
    if (ServiceTimeout !== undefined) {
      if (isCarrier(ServiceTimeout)) { throw new Error(`[cdktn-bridge] ${where}: ServiceTimeout must be a literal`); }
      const n = Number(ServiceTimeout);
      if (!Number.isInteger(n) || n < 1 || n > 3600) { throw new Error(`[cdktn-bridge] ${where}: ServiceTimeout ${ServiceTimeout} outside 1..3600`); }
      cr.serviceTimeout = n;
    }
    if (Object.keys(rest).length) { cr.resourceProperties = this.crValue(rest); }
    return cr;
  }

  /**
   * A custom-resource property value as CloudFormation delivers it: scalars → strings, structure kept. Strings and
   * keys sit in template positions of resource_properties, so they are rendered by `cfnText`.
   */
  private crValue(v: any): any {
    // a deploy-time Fn::If, or a list/map holding one that may be NoValue (removed in CFN, null in Terraform): one
    // expression, every leaf a string as CloudFormation delivers it
    const filtered = Array.isArray(v) ? v.some(x => mayBeNull(this.val(x))) : v && typeof v === 'object' && !isCarrier(v) && Object.values(v).some(x => mayBeNull(this.val(x)));
    if (filtered || (isCarrier(v) && this.val(v) instanceof IfValue)) { return exprToken(exprData(this.val(v), crScalar)); }
    if (isCarrier(v)) {
      const n = v[CARRIER] as any;
      const t = this.val(v);
      if (n.kind === 'number' || n.kind === 'bool') { return Token.asString(Fn.tostring(t)); }
      return typeof t === 'string' ? cfnText(t) : t;
    }
    if (typeof v === 'number' || typeof v === 'boolean') { return String(v); }
    if (typeof v === 'string') { return cfnText(v); }
    if (Array.isArray(v)) { return v.map(x => this.crValue(x)).filter(x => x !== undefined); }
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([a, b]) => [cfnText(a), this.crValue(b)]).filter(([, b]) => b !== undefined));
    }
    return v;
  }

  /**
   * An output of the root module. An Export becomes a plain output too: CloudFormation export names have no Terraform
   * counterpart; another stack of the app reads the output through terraform_remote_state (importToken).
   */
  private output(el: cdk.CfnElement, lid: string, o: any) {
    for (const k of Object.keys(o)) {
      if (k !== 'Value' && k !== 'Description' && k !== 'Condition' && k !== 'Export') { throw new Error(`[cdktn-bridge] Output ${lid}: unknown key ${k}`); } // Condition: true at synth here
    }
    if (o.Export !== undefined && (typeof o.Export !== 'object' || Object.keys(o.Export).some(k => k !== 'Name'))) { throw new Error(`[cdktn-bridge] Output ${lid}: Export ${JSON.stringify(o.Export).slice(0, 200)} is not {Name}`); }
    const entry = this.root.outputIndex().find(e => e.owner === this && e.lid === lid);
    if (!entry) { throw new Error(`[cdktn-bridge] Output ${lid} of ${this.cdkStack.node.path} is not in the output index`); }
    const value = this.val(o.Value); // a string (template position) or a list/number token
    const rendered = containsIf(value) ? exprToken(exprData(value)) : typeof value === 'string' ? cfnText(value) : value;
    const out = this.own(new TerraformOutput(el, 'Tf', { value: rendered, description: o.Description, ...(entry.sensitive ? { sensitive: true } : {}) }));
    out.overrideLogicalId(entry.tf);
    const waits = [...[...this.rolls].filter(([g]) => refersTo(o.Value, g)).map(([, r]) => r.res), ...this.signalWaitsOf([o.Value])];
    // plain addresses: core renders an output's dependables as "${...}"
    if (waits.length) { out.addOverride('depends_on', waits.map(r => dependable(r))); }
    this.report.outputs.push(lid);
    if (entry.exportNameUnknown) {
      this.report.warnings.push(`Output ${lid}: its export name is only known at deploy (it refers to a resource or a parameter); the output is emitted, but no stack of this app can import it by name`);
    }
    if (entry.exportName !== undefined) {
      const generated = entry.el.node.id.startsWith('Output{');
      (this.root.report.exports ??= {})[entry.stockExportName ?? entry.exportName] = {
        output: entry.tf, name: !generated ? 'user' : entry.stockExportName !== undefined ? 'stock-equivalent' : 'bridge', ...(entry.sensitive ? { sensitive: true } : {}),
      };
    }
  }

  // ---------------------------------------------------------------- cross-stack references

  /** the top-level bridges of the same app */
  private appStacks(): StackBridge[] {
    return [...bridges.values()].filter(b => !b.parentBridge && b.cdkStack.node.root === this.cdkStack.node.root);
  }

  /**
   * The account and region this stack deploys to: where CloudFormation export names and stack names are unique (the
   * same Stage per environment exports the same names). The account is undefined for an env-agnostic stack; the
   * region is the stack's own, else the provider region.
   */
  public get envScope(): EnvScope {
    const r = this.root;
    return { account: cdk.Token.isUnresolved(r.cdkStack.account) ? undefined : r.cdkStack.account, region: r.concreteRegion ?? r.region };
  }

  /** the top-level bridges of this app in the same account and region as `scope` */
  private stacksIn(scope: EnvScope): StackBridge[] { return this.appStacks().filter(b => sameEnv(b.envScope, scope)); }

  /** an output for messages: its stack and Terraform output name (an aws-cdk-generated output's construct id carries the bridge's internal text) */
  private static label(e: OutputEntry): string { return `${e.owner.root.cdkStack.node.path} (output ${e.tf})`; }

  /** an export or import name as text: a literal, or one the bridge folds at synth (Fn::Join / Fn::Sub over AWS::StackName etc.) */
  private nameConst(v: any): Const { return this.constOf(this.subAsConcat(v)); }

  /** Fn::Sub carriers rewritten as concatenations of their parts (pseudo parameters, parameters, variables), for constOf */
  private subAsConcat(v: any): any {
    if (Array.isArray(v)) { return v.map(x => this.subAsConcat(x)); }
    if (!isCarrier(v)) { return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.subAsConcat(x)])) : v; }
    const n = v[CARRIER] as any;
    if (n.t !== 'sub') { return { [CARRIER]: Object.fromEntries(Object.entries(n).map(([k, x]) => [k, this.subAsConcat(x)])) }; }
    const deployTime = carrier({ t: 'deploy-time' } as any); // constOf: not known at synth
    const parts: any[] = [];
    let last = 0;
    for (const m of (n.body as string).matchAll(/\$\{([^}]*)\}/g)) {
      parts.push(n.body.slice(last, m.index));
      last = m.index! + m[0].length;
      const name = m[1];
      if (name.startsWith('!')) { parts.push(`\${${name.slice(1)}}`); continue; }
      if (n.vars && Object.prototype.hasOwnProperty.call(n.vars, name)) { parts.push(this.subAsConcat(n.vars[name])); continue; }
      if (name.startsWith('AWS::')) { parts.push(carrier({ t: 'pseudo', name } as any)); continue; }
      let el: cdk.CfnElement | undefined;
      try { el = name.includes('.') ? undefined : this.findL1(name); } catch { el = undefined; }
      parts.push(el instanceof cdk.CfnParameter ? carrier({ t: 'param', lid: name } as any) : deployTime);
    }
    parts.push(n.body.slice(last));
    return carrier({ t: 'concat', parts } as any);
  }

  /**
   * The outputs of this top-level stack another stack can read: every top-level output (Fn::GetStackOutput reads any),
   * plus the exported outputs of its nested stacks. Read from the template fragments (pure), so a consumer can look
   * them up whether or not the producer has materialized. aws-cdk-generated outputs get the names stock aws-cdk gives.
   */
  public outputIndex(): OutputEntry[] {
    if (this.parentBridge) { return this.root.outputIndex(); }
    if (this.outIndex) { return this.outIndex; }
    const out: OutputEntry[] = [];
    for (const b of this.group) {
      for (const el of b.cdkStack.node.findAll()) {
        if (!(el instanceof cdk.CfnOutput) || cdk.Stack.of(el) !== b.cdkStack) { continue; }
        const frag = b.cdkStack.resolve(cdk.SynthesisBackendSupportBeta1.templateFragment(el));
        for (const [lid, def] of Object.entries<any>(frag.Outputs ?? {})) {
          const raw = def?.Export?.Name;
          if (b.parentBridge && raw === undefined) { continue; } // a nested output without Export is not emitted
          // a token name (Fn.join / Fn.sub over AWS::StackName) is folded; one only known at deploy is still an output
          const c = raw === undefined || typeof raw === 'string' ? undefined : b.nameConst(raw);
          const name: string | undefined = c === undefined ? raw : c.c && typeof c.v === 'string' ? c.v : undefined;
          const stock = b.parentBridge ? {} : stockNames(el, lid, name);
          out.push({
            owner: b, el, lid, tf: b.prefix + tfName(stock.lid ?? lid), exportName: name, stockExportName: stock.exportName, sensitive: b.refersToNoEcho(def?.Value),
            ...(raw !== undefined && name === undefined ? { exportNameUnknown: true } : {}),
          });
        }
      }
    }
    // cached once this stack materializes; before that its Stage may not be prepared yet (aws-cdk adds the Exports of
    // a strong reference when the Stage synthesizes), and another Stage's consumer may be looking
    if (this.materializeStarted) { this.outIndex = out; }
    return out;
  }

  /** a value that refers to a NoEcho parameter of this stack (Terraform requires such an output to be sensitive) */
  private refersToNoEcho(v: any): boolean {
    if (Array.isArray(v)) { return v.some(x => this.refersToNoEcho(x)); }
    if (!v || typeof v !== 'object') { return false; }
    if (isCarrier(v)) {
      const n = v[CARRIER] as any;
      // a handle's Ref is its presigned URL, Sensitive in cfncompat
      if (n.t === 'ref' && n.type === 'AWS::CloudFormation::WaitConditionHandle' && n.attr === 'Ref') { return true; }
      if (n.t === 'param') {
        const p = this.cdkStack.node.findAll().find(c => c instanceof cdk.CfnParameter && cdk.Stack.of(c) === this.cdkStack && this.cdkStack.resolve(c.logicalId) === n.lid) as cdk.CfnParameter | undefined;
        if (p?.noEcho) { return true; }
      }
      return Object.values(n).some(x => this.refersToNoEcho(x));
    }
    return Object.values(v).some(x => this.refersToNoEcho(x));
  }

  /**
   * The producer of an export name among the stacks of this app in the same account and region (CloudFormation's
   * scope for export names; undefined: none). Two producers there, or this stack itself, are errors.
   */
  private findExport(name: string): OutputEntry | undefined {
    const scope = this.envScope;
    const hits = this.stacksIn(scope).flatMap(b => b.outputIndex().filter(e => e.exportName !== undefined && (e.exportName === name || e.stockExportName === name)));
    if (hits.length > 1) {
      throw new Error(`[cdktn-bridge] ${this.cdkStack.node.path}: Fn::ImportValue ${name}: exported by ${hits.map(StackBridge.label).join(' and ')}, `
        + `all in account ${scope.account ?? '(env-agnostic)'} region ${scope.region} (CloudFormation export names are unique per account and region)`);
    }
    const hit = hits[0];
    if (hit && hit.owner.root === this.root) { throw new Error(`[cdktn-bridge] ${this.cdkStack.node.path}: Fn::ImportValue ${name} of an export of the same stack (${StackBridge.label(hit)}); CloudFormation rejects it too`); }
    return hit;
  }

  /** a value for an export no stack of the app produces, from context IMPORT_VALUES_CONTEXT (undefined: none) */
  private importPin(name: string): string | undefined {
    const pins = this.cdkStack.node.tryGetContext(IMPORT_VALUES_CONTEXT);
    if (!pins || typeof pins !== 'object' || !Object.prototype.hasOwnProperty.call(pins, name)) { return undefined; }
    const v = pins[name];
    if (typeof v !== 'string') { throw new Error(`[cdktn-bridge] context ${IMPORT_VALUES_CONTEXT} value for ${name} must be a string (CloudFormation exports are strings; a list export is its items joined, as aws-cdk exports lists with "||")`); }
    return v;
  }

  private importName(node: any): string {
    const c = this.nameConst(this.fold(node));
    if (!c.c || typeof c.v !== 'string') { throw new Error(`[cdktn-bridge] ${this.cdkStack.node.path}: Fn::ImportValue of a name that is not known at synth (${JSON.stringify(node).slice(0, 200)})`); }
    return c.v;
  }

  /** Fn::ImportValue: the producer's output read through terraform_remote_state, or a context value for an external export */
  private importToken(nameNode: any): any {
    const name = this.importName(nameNode);
    const hit = this.findExport(name);
    const pin = this.importPin(name);
    if (hit) {
      if (pin !== undefined) { this.report.warnings.push(`context ${IMPORT_VALUES_CONTEXT} value for ${name} ignored: ${hit.owner.root.cdkStack.node.path} in this app exports it`); }
      return this.root.readOutput(hit, 'Fn::ImportValue', hit.stockExportName ?? name);
    }
    if (pin !== undefined) {
      (this.root.report.importValues ??= {})[name] = pin;
      return pin;
    }
    const unknown = this.stacksIn(this.envScope).flatMap(b => b.outputIndex().filter(e => e.exportNameUnknown)).map(StackBridge.label);
    throw new Error(`[cdktn-bridge] ${this.cdkStack.node.path}: Fn::ImportValue ${name}: no stack of this app in the same account and region exports it`
      + `${unknown.length ? ` (export names only known at deploy: ${unknown.join(', ')})` : ''}. An export made outside the app (another `
      + `CloudFormation stack) has no Terraform equivalent; supply its value with context "${IMPORT_VALUES_CONTEXT}": {"${name}": "<value>"}`);
  }

  /** Fn::GetStackOutput (a weak reference): the producer's output, read like an import; RoleArn has no counterpart */
  private stackOutputToken(n: Extract<Node, { t: 'sgo' }>): any {
    const s = this.constOf(this.fold(n.stack)), o = this.constOf(this.fold(n.output));
    const label = `Fn::GetStackOutput ${s.c ? s.v : '?'}.${o.c ? o.v : '?'}`;
    if (!s.c || !o.c || typeof s.v !== 'string' || typeof o.v !== 'string') { throw new Error(`[cdktn-bridge] ${this.cdkStack.node.path}: ${label}: stack name and output name must be known at synth`); }
    // stack names are unique per account and region: the producer's region is Region when given (cross-region), else ours
    const region = n.region === undefined ? undefined : this.constOf(this.fold(n.region));
    const known = region === undefined ? this.envScope.region : region.c && typeof region.v === 'string' ? region.v : undefined;
    const scope = { account: this.envScope.account, region: known ?? '(any)' };
    // a Region not known at synth: matched on the stack name and account only
    const producers = this.appStacks().filter(b => b.cdkStack.stackName === s.v && sameEnv(b.envScope, { ...scope, region: known ?? b.envScope.region }));
    if (producers.length !== 1) {
      throw new Error(`[cdktn-bridge] ${this.cdkStack.node.path}: ${label}: ${producers.length ? `several stacks (${producers.map(p => p.cdkStack.node.path).join(', ')})` : 'no stack'} of this app `
        + `named ${s.v} in account ${scope.account ?? '(env-agnostic)'} region ${scope.region} (an output of a stack outside the app has no Terraform equivalent)`);
    }
    const p = producers[0];
    if (p === this.root) { throw new Error(`[cdktn-bridge] ${this.cdkStack.node.path}: ${label} reads its own stack`); }
    const e = p.outputIndex().find(x => x.owner === p && x.lid === o.v);
    if (!e) { throw new Error(`[cdktn-bridge] ${this.cdkStack.node.path}: ${label}: ${p.cdkStack.node.path} has no output ${o.v}`); }
    const named = `Fn::GetStackOutput ${s.v}.${e.tf}`; // the output as named in Terraform (stock aws-cdk's logical id)
    if (n.role !== undefined) { this.report.warnings.push(`${named}: RoleArn dropped: the consumer reads the producer's state with its own backend credentials (no role is assumed)`); }
    return this.root.readOutput(e, 'Fn::GetStackOutput');
  }

  /** (top-level consumer) an output of another stack: one terraform_remote_state per producer, the read recorded in `imports` */
  private readOutput(e: OutputEntry, via: 'Fn::ImportValue' | 'Fn::GetStackOutput', exportName?: string): string {
    const producer = e.owner.root;
    let rs = this.remoteStates.get(producer);
    if (!rs) {
      const name = remoteStateName(producer.tfStack, this.remoteStateNames);
      const what = exportName !== undefined ? `export ${exportName}` : `output ${e.lid}`;
      rs = remoteStateFor(this, producer, name, `${this.cdkStack.node.path} reading ${what} of ${producer.cdkStack.node.path}`);
      rs.overrideLogicalId(name);
      this.remoteStates.set(producer, rs);
    }
    this.producers.add(producer);
    const imports = (this.report.imports ??= []);
    if (!imports.some(i => i.producer === producer.tfStack.node.id && i.output === e.tf)) {
      const manifest = producerManifest(this.cdkStack, producer.cdkStack); // a literal import from another Stage's assembly
      imports.push({ producer: producer.tfStack.node.id, producerStack: producer.cdkStack.stackName, output: e.tf, ...(exportName !== undefined ? { export: exportName } : {}), via, ...(manifest ? { manifest } : {}) });
    }
    const v = rs.getString(e.tf);
    // remote state does not carry the producer's `sensitive` to the consumer: re-mark it
    return e.sensitive ? Token.asString(Fn.sensitive(v)) : v;
  }

  // ---------------------------------------------------------------- carrier → cdktn

  /** an aws-cdk resolved value (from a foreign token) → cdktn value; the position is unknown, so expression-safe */
  public toTf(v: any): any { return this.arg(v); }

  /**
   * Carriers → cdktn tokens; literal text stays raw (CloudFormation text). Whoever writes the value renders it:
   * fromCfn for Cc properties, `cfnText` for the bridge's template positions, `exprText` for expressions.
   */
  private val(v: any): any {
    if (isCarrier(v)) { return this.tokenOf(v[CARRIER]); }
    if (v instanceof IfValue) { return v; }
    if (Array.isArray(v)) { return v.map(x => this.val(x)).filter(x => x !== undefined); }
    if (v && typeof v === 'object') {
      // a token key (stringify only): a token string key, which fromCfn's document rendering turns into zipmap()
      const entry = ([a, b]: [string, any]) => (a.startsWith(INTRINSIC_KEY) ? [this.str(b[0]), this.val(b[1])] : [a, this.val(b)]);
      return Object.fromEntries(Object.entries(v).map(entry).filter(([, b]) => b !== undefined));
    }
    return v;
  }

  private str(v: any): string {
    const x = this.val(v);
    if (typeof x === 'string') { return x; }
    if (containsIf(x)) { return exprToken(exprData(x, crScalar)); } // a NoValue branch is null
    if (typeof x === 'number' || typeof x === 'boolean') { return String(x); }
    if (Array.isArray(x)) { throw new Error(`[cdktn-bridge] a list value used in a string position`); }
    return Token.asString(x);
  }

  /** a value as a provider-function argument (an expression position): every string by `exprText` */
  private arg(v: any): any {
    const x = this.val(v);
    return containsIf(x) ? new HclExpr(exprData(x)) : strings(x, exprText);
  }

  /** literal parts and carriers concatenated raw (Fn::Join over a static list, concat); rendered by the writer */
  private concat(parts: any[]): string {
    // inside a concatenation a NoValue branch is the empty string (CloudFormation's Fn::Join drops the element)
    return parts.map(p => {
      if (typeof p === 'string') { return p; }
      const x = this.val(p);
      return containsIf(x) ? exprToken(exprData(emptyForNoValue(x), crScalar)) : this.str(p);
    }).join('');
  }

  /**
   * Stack.toJsonString: the runtime's `cfnDocument` (provider-canonical; `jsonencode` when it holds a token, which
   * is one token for every writer). A static one stays raw text (escapeInterpolation false), like any literal.
   */
  private json(value: any): string {
    const label = 'Stack.toJsonString';
    if (!hasDynamic(value)) { return cfnDocument(value, { label, escapeInterpolation: false }); }
    const x = this.val(value);
    if (containsIf(x)) { throw new Error(`[cdktn-bridge] ${label}: a deploy-time Fn::If inside a JSON document is not supported`); }
    return cfnDocument(x, { label });
  }

  private tokenOf(n: Node): any {
    switch (n.t) {
      case 'ref': return this.attrToken(n.lid, n.type, n.attr, n.kind);
      case 'param': return this.paramValue(n.lid);
      case 'pseudo': return this.pseudoToken(n.name);
      case 'azs': return this.azsOf(n.region).names;
      case 'fn': return this.fnToken(n);
      case 'join': {
        if (Array.isArray(n.values)) {
          const values = n.values.filter((x: any) => !(isCarrier(x) && x[CARRIER].t === 'null')); // NoValue: no element, no delimiter
          // an element that may be NoValue at deploy time: cfncompat join over the filtered list
          if (values.some((x: any) => mayBeNull(this.val(x)))) { return this.cf.join(exprText(n.delim), this.arg(values)); }
          const parts = values.flatMap((x: any, i: number) => (i ? [n.delim, x] : [x]));
          return this.concat(parts);
        }
        return this.cf.join(exprText(n.delim), this.arg(n.values));
      }
      case 'concat': return this.concat(n.parts);
      case 'sub': return this.subToken(n);
      case 'json': return n.value === undefined ? undefined : this.json(n.value); // toJsonString(undefined): CFN omits it
      case 'tf': {
        if (!(n.id in tfValues)) { throw new Error(`[cdktn-bridge] unknown toCdk value ${n.id}`); }
        return tfValues[n.id];
      }
      case 'null': return undefined;
      case 'import': return this.importToken(n.name);
      case 'sgo': return this.stackOutputToken(n);
      case 'cond': return this.condToken(n.lid);
      case 'if': {
        // folded in materialize; a value reaching here unfolded (a foreign token) is folded now
        const c = this.condition(condName(n.cond));
        return c.c ? this.val(c.v ? n.a : n.b) : new IfValue(this.condToken(n.cond), this.val(n.a), this.val(n.b));
      }
      case 'fim': {
        const f = this.foldFindInMap(n);
        if (!isCarrier(f) || f[CARRIER].t !== 'fim') { return this.val(f); }
        const m = f[CARRIER] as any;
        const r = this.cf.findInMap(this.mappingLocal(m.map), exprText(this.str(m.k1)), exprText(this.str(m.k2)), m.hasDef ? [this.arg(m.def)] : []);
        return Token.asString(r); // a string or a list of strings; a single token stands for either
      }
    }
  }

  private attrToken(lid: string, cfnType: string, attr: string, kind?: Kind): any {
    if (WAIT_CONDITION_TYPES[cfnType]) { return this.waitAttr(lid, cfnType, attr); }
    if (this.absent.has(lid)) { throw new Error(`[cdktn-bridge] reference to ${lid}.${attr}, which Condition ${this.absent.get(lid)} removes at synth (CloudFormation rejects it too)`); }
    if (cfnType === CFN_JSON) { return this.cfnJsonValue(lid, attr); }
    if (this.folded.has(lid)) { throw new Error(`[cdktn-bridge] reference to ${lid}.${attr}: the CfnJson provider is not emitted (CfnJson is folded)`); }
    const nested = cfnType === CFN_STACK ? this.nestedByLid.get(lid) : undefined;
    if (nested) {
      // Ref = the nested stack's (synthetic) stack id; GetAtt Outputs.X = the child's expression for output X
      if (attr === 'Ref') { return nested.pseudoToken('AWS::StackId'); }
      if (attr.startsWith('Outputs.')) { return nested.nestedOutputValue(attr.slice('Outputs.'.length), `${this.cdkStack.node.path} ${lid}.${attr}`); }
      throw new Error(`[cdktn-bridge] ${lid}.${attr}: a flattened nested stack has no attribute ${attr}`);
    }
    if (identityRefs) { const t = this.identityToken(lid, cfnType, attr, kind); if (t !== undefined) { return t; } }
    const l1 = this.l1ByLid.get(lid) ?? this.findL1(lid);
    const res = this.resourceFor(l1 as cdk.CfnResource) as TerraformResource;
    if (isCustomType(cfnType)) {
      // Ref = the handler's PhysicalResourceId; GetAtt X = the response Data["X"]
      if (attr === 'Ref') { return res.getStringAttribute('physical_resource_id'); }
      const a = `data[${JSON.stringify(attr)}]`;
      return kind === 'list' ? res.getListAttribute(a) : kind === 'number' ? res.getNumberAttribute(a) : res.getStringAttribute(a);
    }
    const one = (a: string) => (kind === 'list' ? res.getListAttribute(a) : kind === 'number' ? res.getNumberAttribute(a) : res.getStringAttribute(a));
    if (attr !== 'Ref') { return one(tfAttr(cfnType, attr)); }
    if (cfnType === 'AWS::Events::Rule') { return this.eventsRuleRef(lid, res); }
    const r = refParts(cfnType);
    return r.composite ? r.attributes.map(a => res.getStringAttribute(a)).join('|') : one(r.attributes[0]);
  }

  /**
   * Ref on AWS::Events::Rule: the bridge data marks it conditional (composite `[EventBusName, Name]` with an optional
   * part). CloudFormation returns the rule name for a rule on the default bus (EventBusName absent) and
   * `<EventBusName>|<Name>` otherwise; decided here from the resource's own EventBusName.
   */
  private eventsRuleRef(lid: string, res: TerraformResource): string {
    const def = this.items.find(i => i.section === 'Resources' && i.lid === lid)?.def;
    const bus = def?.Properties?.EventBusName;
    const name = res.getStringAttribute('name');
    return bus === undefined || (isCarrier(bus) && bus[CARRIER].t === 'null') ? name : `${res.getStringAttribute('event_bus_name')}|${name}`;
  }

  private findL1(lid: string): cdk.CfnElement {
    const el = this.cdkStack.node.findAll().find(c => cdk.CfnElement.isCfnElement(c) && this.cdkStack.resolve((c as cdk.CfnElement).logicalId) === lid);
    if (!el) { throw new Error(`[cdktn-bridge] reference to unknown logical id ${lid}`); }
    this.l1ByLid.set(lid, el as cdk.CfnElement);
    return el as cdk.CfnElement;
  }

  private pseudoToken(name: string): any {
    // a nested stack shares its root's account, region, partition and URL suffix; its own data source carries its name
    if (this.parentBridge && !STACK_OWN_PSEUDO.has(name)) { return this.root.pseudoToken(name); }
    if (!this.pseudo) {
      const arns = this.nestedDef?.def.Properties?.NotificationARNs;
      this.pseudo = new DataCfncompatPseudoParameters(this.tfStack, `${this.prefix}Pseudo`, { stackName: this.stackNameLiteral, ...(isLiteralList(arns) ? { notificationArns: arns } : {}) });
      this.pseudo.overrideLogicalId(`${this.prefix}pseudo`);
    }
    return (this.pseudo as any)[PSEUDO_ATTR[name]];
  }

  /** stack tags as CloudFormation propagates them: a nested stack's resources get its ancestors' tags, then the CfnStack's Tags, then its own */
  private stackTags(): Record<string, string> {
    if (!this.parentBridge) { return this.cdkStack.tags.tagValues(); }
    const cfnStackTags = this.nestedDef?.def.Properties?.Tags;
    const own: Record<string, string> = {};
    for (const t of Array.isArray(cfnStackTags) ? cfnStackTags : []) {
      if (typeof t?.Key !== 'string' || typeof t?.Value !== 'string') { throw new Error(`[cdktn-bridge] ${this.cdkStack.node.path}: a nested stack tag is not a literal`); }
      own[t.Key] = t.Value;
    }
    return { ...this.parentBridge.stackTags(), ...own, ...this.cdkStack.tags.tagValues() };
  }

  /** the stack tags CloudFormation would copy onto this stack's resources (`aws:` keys are reserved) */
  private resourceStackTags(): Record<string, string> {
    return Object.fromEntries(Object.entries(this.stackTags()).filter(([k]) => !k.startsWith('aws:')));
  }

  private azsOf(region: any): DataCfncompatAvailabilityZones {
    if (this.parentBridge) { return this.root.azsOf(region); } // same region: one data source per module
    const r = region === '' || region === undefined ? '' : cfnText(this.str(region));
    if (!this.azs.has(r)) {
      const d = new DataCfncompatAvailabilityZones(this.tfStack, `Azs${this.azs.size}`, r === '' ? {} : { region: r });
      d.overrideLogicalId(r === '' ? 'azs' : `azs_${this.azs.size}`);
      this.azs.set(r, d);
    }
    return this.azs.get(r)!;
  }

  private fnToken(n: Extract<Node, { t: 'fn' }>): any {
    const a = n.args.map(x => this.arg(x));
    const s = (i: number) => exprText(this.str(n.args[i]));
    const cf = this.cf;
    let r: any;
    switch (n.fn) {
      case 'base64': r = cf.base64(s(0)); break;
      case 'select': r = cf.select(a[0], a[1]); break;
      case 'split':
        // CloudFormation rejects an absent source; one the bridge sees is e.g. the TemplateURL of a flattened nested stack
        if (n.args[1] === undefined || n.args[1] === null) { throw new Error(`[cdktn-bridge] Fn::Split of an absent value (a flattened nested stack has no TemplateURL)`); }
        r = cf.split(s(0), s(1)); break;
      case 'cidr': r = cf.cidr(s(0), a[1], a[2]); break;
      case 'length': r = cf.lengthOf(a[0]); break;
      case 'condition_equals': r = cf.conditionEquals(a[0], a[1]); break;
      case 'condition_and': r = cf.conditionAnd(a[0]); break;
      case 'condition_or': r = cf.conditionOr(a[0]); break;
      case 'condition_not': r = cf.conditionNot(a[0]); break;
      case 'condition_contains': r = cf.conditionContains(a[0], a[1]); break;
      default: throw new Error(`[cdktn-bridge] no cfncompat binding for ${n.fn}`);
    }
    return n.kind === 'string' && typeof r !== 'string' ? Token.asString(r) : r;
  }

  /** Fn::Sub: implicit ${Name} / ${Name.Attr} / ${AWS::X} are resolved here into explicit variables */
  private subToken(n: Extract<Node, { t: 'sub' }>): any {
    const vars: Record<string, string> = {};
    for (const [k, v] of Object.entries(n.vars ?? {})) { vars[k] = exprText(this.str(v)); }
    for (const m of n.body.matchAll(/\$\{([^!}][^}]*)\}/g)) {
      const name = m[1];
      if (name in vars) { continue; }
      if (name.startsWith('AWS::')) { vars[name] = this.pseudoToken(name); continue; }
      const [rlid, attr] = name.split('.', 2);
      const l1: any = this.l1ByLid.get(rlid) ?? this.findL1(rlid);
      if (l1 instanceof cdk.CfnParameter) {
        const c = this.paramConst(rlid);
        vars[name] = c.c ? exprText(String(c.v)) : Token.asString(this.paramValue(rlid)); // a pinned parameter is a literal
        continue;
      }
      if (this.nestedByLid.has(rlid)) { vars[name] = this.attrToken(rlid, CFN_STACK, name.slice(rlid.length + 1), 'string'); continue; }
      vars[name] = this.attrToken(rlid, l1.cfnResourceType, attr ?? 'Ref', 'string');
    }
    return this.cf.sub(exprText(n.body), vars);
  }
}

// ---------------------------------------------------------------- helpers

/**
 * The Terraform name of a CFN logical id. CFN allows a leading digit, a Terraform name must start with a letter or
 * `_`. CFN logical ids are [A-Za-z0-9] only, so the `_`-prefixed form cannot collide with another one.
 */
export const tfName = (lid: string) => (/^[0-9]/.test(lid) ? `_${lid}` : lid);

/** the Auto Scaling API type of a MixedInstancesPolicy field at path `at` (array indexes skipped), when it is a scalar the decode is strict about */
function mixedFieldKind(at: string[]): 'number' | 'string' | 'bool' | undefined {
  const k = at[at.length - 1];
  const parent = at[at.length - 2];
  if (parent === 'InstancesDistribution') {
    return ['OnDemandBaseCapacity', 'OnDemandPercentageAboveBaseCapacity', 'SpotInstancePools'].includes(k) ? 'number' : k === 'SpotMaxPrice' ? 'string' : undefined;
  }
  if (k === 'WeightedCapacity' && parent === 'Overrides') { return 'string'; }
  if (k === 'Version' && parent === 'LaunchTemplateSpecification') { return 'string'; }
  const req = at.lastIndexOf('InstanceRequirements');
  if (req < 0) { return undefined; }
  if (req === at.length - 2) {
    if (k === 'RequireHibernateSupport') { return 'bool'; }
    return ['MaxSpotPriceAsPercentageOfOptimalOnDemandPrice', 'OnDemandMaxPricePercentageOverLowestPrice', 'SpotMaxPricePercentageOverLowestPrice'].includes(k) ? 'number' : undefined;
  }
  return req === at.length - 3 && (k === 'Min' || k === 'Max') ? 'number' : undefined;
}

/** the launch template specifications of a CloudFormation MixedInstancesPolicy (the main one and the overrides') */
function mixedSpecs(mip: any): any[] {
  const lt = mip?.LaunchTemplate;
  return [lt?.LaunchTemplateSpecification, ...(Array.isArray(lt?.Overrides) ? lt.Overrides.map((o: any) => o?.LaunchTemplateSpecification) : [])].filter(x => x !== undefined);
}

/** every string leaf of a value, carriers included (an Fn::If branch, say) */
function stringsIn(v: any, out: string[] = []): string[] {
  if (typeof v === 'string') { out.push(v); } else if (v && typeof v === 'object') { Object.values(v).forEach(x => stringsIn(x, out)); }
  return out;
}

/**
 * The awscc binding's tag property candidates of a CloudFormation type: top-level, named `...Tags`, a string map or
 * free-form JSON (MAP), or a list of Key/Value objects (STANDARD; with PropagateAtLaunch, AUTOSCALING_GROUP).
 */
function rawTagProperties(cfnType: string): Array<{ name: string; type: cdk.TagType }> {
  if (isCustomType(cfnType)) { return []; }
  let e: any;
  try { e = entryOf(cfnType); } catch { return []; } // unsupported: raised where the resource is materialized
  if (e.state !== 'generated') { return []; }
  const shape: CfnShape = cfnShapeOf(ccClass(e));
  const out: Array<{ name: string; type: cdk.TagType }> = [];
  for (const [name, entry] of Object.entries(shape.l[0])) {
    if (!name.endsWith('Tags')) { continue; }
    const code = typeof entry === 'string' ? entry : Array.isArray(entry) ? entry[0] : '';
    const level = /^[[(]@(\d+)[\])]$/.exec(code);
    const item = level ? shape.l[Number(level[1])] : undefined;
    if (code === '<s>' || code === 'j') { out.push({ name, type: cdk.TagType.MAP }); }
    else if (item && 'Key' in item && 'Value' in item) { out.push({ name, type: 'PropagateAtLaunch' in item ? cdk.TagType.AUTOSCALING_GROUP : cdk.TagType.STANDARD }); }
  }
  return out;
}

/** the tag manager keeps deploy-time items (Fn::If) after the literal tags: one that can carry a stack tag's key would duplicate it */
function assertNoDynamicClash(where: string, v: any, keys: string[]) {
  const clash = Array.isArray(v) ? keys.filter(k => tagKeysIn(v.filter((t: any) => typeof t?.Key !== 'string' || isCarrier(t))).has(k)) : [];
  if (clash.length) { throw new Error(`[cdktn-bridge] ${where}: a deploy-time tag item can set the stack tag key ${clash.join(', ')}, which would then appear twice`); }
}

/** literal `Key`s of tag objects at any depth (inside Fn::If branches too) */
function tagKeysIn(v: any, out = new Set<string>()): Set<string> {
  if (v && typeof v === 'object') {
    if (typeof v.Key === 'string') { out.add(v.Key); }
    Object.values(v).forEach(x => tagKeysIn(x, out));
  }
  return out;
}

/** logical ids a value refers to (Ref / GetAtt carriers, at any depth) */
function refsIn(v: any, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) { v.forEach(x => refsIn(x, out)); return out; }
  if (!v || typeof v !== 'object') { return out; }
  if (isCarrier(v) && v[CARRIER].t === 'ref') { out.add((v[CARRIER] as any).lid); }
  for (const x of Object.values(v)) { refsIn(x, out); }
  return out;
}
const refersTo = (v: any, lid: string) => refsIn(v).has(lid);
const WAIT_CONDITION = 'AWS::CloudFormation::WaitCondition';
/** the handle URL is signed once, at the handle's create; cfncompat_wait_condition refuses a URL that expires before its timeout ends */
const URL_RENEWAL_LOSS = 'the URL expires 7 days after the handle was created (sooner with temporary credentials) and is not renewed when only the wait is re-created '
  + '(a re-apply after a failed or timed-out wait, or a target replacement the handle\'s generation does not see): from 7 days minus the timeout on, the wait\'s URL-expiry '
  + 'pre-check then fails every apply until the handle is replaced (terraform apply -replace=<handle>)';
const WAIT_HANDLE = 'AWS::CloudFormation::WaitConditionHandle';


/** `props` with the value at `path` replaced (copies along the path only) */
function structuredCloneShallow(props: any, path: string[], value: any): any {
  if (!path.length) { return value; }
  return { ...props, [path[0]]: structuredCloneShallow(props?.[path[0]], path.slice(1), value) };
}

/** the metadata keys cfn-init reads from its metadata file */
const INIT_KEYS = ['AWS::CloudFormation::Init', 'AWS::CloudFormation::Authentication'];

/** every string of a plain value through `f` (keys are left alone: provider-function maps have plain keys) */
function strings(v: any, f: (s: string) => string): any {
  if (typeof v === 'string') { return f(v); }
  if (Array.isArray(v)) { return Token.isUnresolved(v) ? v : v.map(x => strings(x, f)); }
  if (v && typeof v === 'object' && !Token.isUnresolved(v)) { return Object.fromEntries(Object.entries(v).map(([a, b]) => [a, strings(b, f)])); }
  return v;
}

/**
 * A string inside an expression (provider-function argument) or in a position the bridge cannot see (toTf). A
 * token or a mixed string: `cfnText` (one token, or `join()`, valid in both). A whole literal: `lit()`, because
 * cfnText's whole-literal form is template text, which cdktn prints raw between quotes inside an expression.
 */
function exprText(s: string): string {
  const t = cfnText(s);
  return Token.isUnresolved(t) ? t : lit(s);
}

/**
 * A whole literal (no token) → a token that renders as exactly that text in either context: inside an expression
 * an HCL-quoted string, in a template the runtime's whole-literal rule (`$${`, `%%{`; with a bare CR one quoted
 * expression). Text cdktn prints unchanged in both passes through. Fn.rawString is NOT used: outside
 * expressions it renders a literal backslash before every '"' and turns newlines into a literal "\n".
 */
function lit(s: string): string {
  return NEEDS_QUOTING.test(s) ? Token.asString(new RawLiteral(s)) : s;
}
const NEEDS_QUOTING = /[\\"\u0000-\u001f]|\$\{|%\{/;
class RawLiteral implements IResolvable {
  public readonly creationStack: string[] = [];
  constructor(private readonly text: string) {}
  public resolve(context: IResolveContext): any {
    if (!context.suppressBraces) { return /\r(?!\n)/.test(this.text) ? `\${${quoted(this.text)}}` : escapeTemplate(this.text); }
    return quoted(this.text);
  }
  public toString() { return this.text; }
}
const escapeTemplate = (x: string) => x.replace(/\$\{/g, () => '$${').replace(/%\{/g, () => '%%{');
/** an HCL quoted string literal (HCL escapes: \\ \" \n \r \t \uNNNN), its ${ / %{ escaped */
function quoted(x: string): string {
  const ESC: Record<string, string> = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
  return `"${escapeTemplate(x.replace(/[\\"\u0000-\u001f]/g, c => ESC[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`))}"`;
}

function hasDynamic(v: any): boolean {
  if (isCarrier(v)) { return true; }
  if (typeof v === 'string') { return TF_MARKER.test(v); }
  return v != null && typeof v === 'object' && Object.values(v).some(hasDynamic);
}

/**
 * A raw `{"Fn::Sub": "<string>"}` object literal (aws-cdk core writes one for the CustomResourceProvider role's
 * managed policy ARN instead of an Fn.sub token, so it never reaches the backend) → the sub carrier the backend
 * would have produced. Only the string form; any other raw intrinsic stays a hard error (assertNoRawIntrinsic).
 */
function lowerRawSub(v: any, at: string, warnings: string[]): any {
  if (Array.isArray(v)) { return v.map((x, i) => lowerRawSub(x, `${at}[${i}]`, warnings)); }
  if (!v || typeof v !== 'object' || isCarrier(v)) { return v; }
  const ks = Object.keys(v);
  if (ks.length === 1 && ks[0] === 'Fn::Sub' && typeof v['Fn::Sub'] === 'string') {
    warnings.push(`raw Fn::Sub object literal at ${at} lowered to cfncompat sub`);
    return { [CARRIER]: { t: 'sub', body: v['Fn::Sub'] } };
  }
  return Object.fromEntries(ks.map(k => [k, lowerRawSub(v[k], `${at}.${k}`, warnings)]));
}

/**
 * CfnResource renders the policy attributes through capitalizePropertyNames, after resolving: a carrier there (a whole
 * policy or member given as Fn.conditionIf, say) has its node keys capitalized too (`T`, `Cond`, `A`). They are
 * restored; data keys keep their case (CloudFormation's). Fn::Sub variable names cannot be restored: an error.
 */
function uncapitalizedPolicies(def: any): any {
  const keys = ['UpdatePolicy', 'CreationPolicy', 'DeletionPolicy', 'UpdateReplacePolicy'].filter(k => def?.[k] !== undefined);
  if (!keys.length) { return def; }
  const fix = (v: any): any => {
    if (Array.isArray(v)) { return v.map(fix); }
    if (!v || typeof v !== 'object') { return v; }
    if (isCarrier(v) && 'T' in (v[CARRIER] as any)) {
      const node: any = Object.fromEntries(Object.entries<any>(v[CARRIER]).map(([k, x]) => [k.charAt(0).toLowerCase() + k.slice(1), fix(x)]));
      if (node.t === 'sub' && node.vars && Object.keys(node.vars).length) { throw new Error('[cdktn-bridge] Fn::Sub with variables in a resource policy attribute: aws-cdk capitalizes the variable names (not supported)'); }
      return { [CARRIER]: node };
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x)]));
  };
  return { ...def, ...Object.fromEntries(keys.map(k => [k, fix(def[k])])) };
}

/** CfnRule capitalizes every key of its resolved Assertions, carrier nodes included: restore the nodes' own keys */
function uncapitalizedCarriers(v: any): any {
  if (Array.isArray(v)) { return v.map(uncapitalizedCarriers); }
  if (!v || typeof v !== 'object') { return v; }
  if (isCarrier(v)) {
    return { [CARRIER]: Object.fromEntries(Object.entries<any>(v[CARRIER]).map(([k, x]) => [k.charAt(0).toLowerCase() + k.slice(1), uncapitalizedCarriers(x)])) };
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, uncapitalizedCarriers(x)]));
}

/**
 * RFC C6: an override deep-merged into or beside a carrier (aws-cdk's deepMerge replaces only the CloudFormation
 * intrinsics it lists, not `Fn::Tf`). Resolved as stock deepMerge resolves an intrinsic: a carrier merged into an object
 * (its key last) replaces the object; an object merged into a carrier (its key first) replaces the carrier. Any other
 * mix stays for assertNoRawIntrinsic (an error).
 */
function overriddenCarriers(v: any): any {
  if (Array.isArray(v)) { return v.map(overriddenCarriers); }
  if (!v || typeof v !== 'object') { return v; }
  const ks = Object.keys(v);
  if (ks.length > 1 && ks[ks.length - 1] === CARRIER) { return overriddenCarriers({ [CARRIER]: v[CARRIER] }); }
  if (ks.length > 1 && ks[0] === CARRIER) { return overriddenCarriers(Object.fromEntries(ks.slice(1).map(k => [k, v[k]]))); }
  if (isCarrier(v)) { return { [CARRIER]: Object.fromEntries(Object.entries<any>(v[CARRIER]).map(([k, x]) => [k, overriddenCarriers(x)])) }; }
  return Object.fromEntries(ks.map(k => [k, overriddenCarriers(v[k])]));
}

function assertNoRawIntrinsic(v: any, at: string) {
  if (Array.isArray(v)) { v.forEach((x, i) => assertNoRawIntrinsic(x, `${at}[${i}]`)); return; }
  if (v && typeof v === 'object') {
    if (isCarrier(v)) { return; }
    const ks = Object.keys(v);
    if (ks.length === 1 && (ks[0] === 'Ref' || ks[0].startsWith('Fn::') || ks[0] === 'Condition')) {
      throw new Error(`[cdktn-bridge] raw CloudFormation intrinsic in ${at}: ${JSON.stringify(v).slice(0, 200)}`);
    }
    if (ks.some(k => k === 'Fn::Tf')) { throw new Error(`[cdktn-bridge] overridden carrier (sibling keys, C6) in ${at}`); }
    for (const k of ks) { assertNoRawIntrinsic(v[k], `${at}.${k}`); }
  }
}

/** the condition name of an Fn::If first argument (a name, or a CfnCondition reference) */
function condName(cond: any): string {
  if (typeof cond === 'string') { return cond; }
  if (isCarrier(cond) && cond[CARRIER].t === 'cond') { return (cond[CARRIER] as any).lid; }
  throw new Error(`[cdktn-bridge] Fn::If condition ${JSON.stringify(cond).slice(0, 120)} is not a condition name`);
}

/** Fn::Equals at synth, as cfncompat's condition_equals compares: canonical strings of strings, numbers and booleans */
function cfnEquals(a: any, b: any): boolean {
  const s = (x: any) => {
    if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') { return String(x); }
    throw new Error(`[cdktn-bridge] Fn::Equals operand ${JSON.stringify(x)} must be a string, number or boolean`);
  };
  return s(a) === s(b);
}

/** the deploy-time inputs of a condition expression, for error messages */
function deployInputs(node: any): string[] {
  const out = new Set<string>();
  const walk = (v: any) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== 'object') { return; }
    if (isCarrier(v)) {
      const n = v[CARRIER] as any;
      if (n.t === 'param') { out.add(`parameter ${n.lid}`); } else if (n.t === 'pseudo') { out.add(n.name); } else if (n.t === 'ref') { out.add(`${n.lid}.${n.attr}`); } else if (n.t === 'cond') { out.add(`condition ${n.lid}`); } else if (n.t === 'tf') { out.add('a cdktn value'); } else if (n.t === 'import') { out.add(`Fn::ImportValue ${typeof n.name === 'string' ? n.name : '?'}`); } else if (n.t === 'sgo') { out.add('Fn::GetStackOutput'); }
      Object.values(n).forEach(walk);
      return;
    }
    Object.values(v).forEach(walk);
  };
  walk(node);
  return out.size ? [...out] : ['unknown'];
}

/** a leaf as CloudFormation delivers it to a custom resource (and in string positions): a string */
function crScalar(x: any): any {
  if (typeof x === 'number') { return Token.isUnresolved(x) ? Token.asString(Fn.tostring(x)) : String(x); }
  if (typeof x === 'boolean') { return String(x); }
  return x;
}

/** NoValue branches of an Fn::If inside a concatenation: the empty string */
function emptyForNoValue(x: any): any {
  return x instanceof IfValue ? new IfValue(x.cond, x.a === undefined ? '' : emptyForNoValue(x.a), x.b === undefined ? '' : emptyForNoValue(x.b)) : x;
}

function shortHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; }
  return `p${h.toString(16)}`;
}

const isLiteralList = (v: any) => Array.isArray(v) && v.every(x => typeof x === 'string');

/**
 * A flattened group writes several stacks into one module: every address must be unique. The prefixes keep ordinary
 * names apart, not all (a top-level decomposed `<lid>_Roles` can equal a nested `Roles`): a clash is an error, not a merged key.
 */
function assertUniqueAddresses(tf: TerraformStack) {
  const seen = new Map<string, string>();
  for (const el of (tf as any).findAll(TerraformElement.isTerraformElement) as TerraformElement[]) {
    const kind = el instanceof TerraformDataSource ? `data.${el.terraformResourceType}` : el instanceof TerraformResource ? el.terraformResourceType
      : el instanceof TerraformLocal ? 'local' : el instanceof TerraformOutput ? 'output' : el instanceof TerraformVariable ? 'var' : undefined;
    if (!kind) { continue; }
    const key = `${kind}.${el.friendlyUniqueId}`;
    if (seen.has(key)) { throw new Error(`[cdktn-bridge] two elements render as ${key}: ${seen.get(key)} and ${el.node.path}`); }
    seen.set(key, el.node.path);
  }
}
