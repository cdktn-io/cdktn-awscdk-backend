/**
 * CloudFormation UpdatePolicy / CreationPolicy: which (attribute, key, resource type) the bridge maps, which need a
 * planned cfncompat resource (research: cfncompat-rolling-update-design.md, cfncompat-signal-design.md), and the
 * opt-in that drops the latter as a recorded loss. Emission lives in materialize.ts (StackBridge.applyPolicies).
 */

/** context key: `true` drops a policy (or a WaitCondition resource) that needs an unbuilt cfncompat resource, as a loss */
export const DROP_UNSUPPORTED_POLICIES_CONTEXT = '@cdktn/bridge:dropUnsupportedPolicies';

const ASG = 'AWS::AutoScaling::AutoScalingGroup';
/** the cfncompat resource UpdatePolicy.AutoScalingRollingUpdate / AutoScalingInstanceRefresh map to (cfncompat RFC 009) */
export const UPDATE_POLICY_RESOURCE = 'cfncompat_autoscaling_update_policy';
/**
 * The cfncompat version pinned in a stack that emits UPDATE_POLICY_RESOURCE: no released cfncompat has it. The
 * binary is built from the RFC 009 branch (README "UpdatePolicy"); the synthesizer's cfncompatVersion option wins.
 */
export const UPDATE_POLICY_CFNCOMPAT_VERSION = '0.4.0-dev.rfc009';

/** how the bridge treats one policy key: `need` set = unsupported (the planned cfncompat resource, or none planned) */
interface KeyRule { types: string[]; need?: string }
const RULES: Record<'UpdatePolicy' | 'CreationPolicy', Record<string, KeyRule>> = {
  UpdatePolicy: {
    AutoScalingScheduledAction: { types: [ASG] },
    AutoScalingReplacingUpdate: { types: [ASG] },
    EnableVersionUpgrade: { types: ['AWS::OpenSearchService::Domain', 'AWS::Elasticsearch::Domain'] },
    UseOnlineResharding: { types: ['AWS::ElastiCache::ReplicationGroup'] },
    AutoScalingRollingUpdate: { types: [ASG] },
    AutoScalingInstanceRefresh: { types: [ASG] },
    CodeDeployLambdaAliasUpdate: { types: ['AWS::Lambda::Alias'], need: 'cfncompat_codedeploy_lambda_alias_update (lands with the signal work, cfncompat RFC 008)' },
    StartFleet: { types: ['AWS::AppStream::Fleet'], need: 'no planned cfncompat resource (non-goal of the rolling-update design)' },
  },
  CreationPolicy: {
    // mapped by StackBridge.prepareSignals (signals.ts, cfncompat RFC 008)
    ResourceSignal: { types: ['AWS::EC2::Instance', ASG, 'AWS::CloudFormation::WaitCondition'] },
    AutoScalingCreationPolicy: { types: [ASG] },
    StartFleet: { types: ['AWS::AppStream::Fleet'], need: 'no planned cfncompat resource (non-goal of the signal design)' },
  },
};

/** CloudFormation types mapped to the cfncompat RFC 008 resources (StackBridge.prepareSignals) */
export const WAIT_CONDITION_TYPES: Record<string, string> = {
  'AWS::CloudFormation::WaitCondition': 'cfncompat_wait_condition',
  'AWS::CloudFormation::WaitConditionHandle': 'cfncompat_wait_condition_handle',
};

/** a CloudFormation boolean as the template carries it */
export const cfnTrue = (v: any) => v === true || v === 'true';

/**
 * The policy booleans the bridge acts on, by path. `strict`: it chooses lifecycle settings, so it must be known at
 * synth (a deploy-time value is an error); otherwise a deploy-time value is recorded as a loss (either value maps the
 * same way: Cloud Control updates in place).
 */
export const POLICY_FLAGS: Record<string, { strict: boolean }> = {
  'UpdatePolicy.AutoScalingReplacingUpdate.WillReplace': { strict: true },
  'UpdatePolicy.AutoScalingScheduledAction.IgnoreUnmodifiedGroupSizeProperties': { strict: true },
  'UpdatePolicy.AutoScalingRollingUpdate.WaitOnResourceSignals': { strict: true },
  'UpdatePolicy.EnableVersionUpgrade': { strict: false },
  'UpdatePolicy.UseOnlineResharding': { strict: false },
};
/** a deploy-time value of a non-strict flag (policyDef) */
export const DEPLOY_TIME = 'deploy-time';

/** a synth-time CloudFormation boolean: true/false or the text "true"/"false" in any case; anything else is an error */
export function cfnBool(v: any, at: string): boolean {
  if (typeof v === 'boolean') { return v; }
  if (typeof v === 'string' && /^(true|false)$/i.test(v)) { return v.toLowerCase() === 'true'; }
  throw new Error(`[cdktn-bridge] ${at} is ${JSON.stringify(v)}: not a CloudFormation boolean (true or false)`);
}

export interface PolicyPlan {
  /** AutoScalingScheduledAction.IgnoreUnmodifiedGroupSizeProperties true */
  ignoreUnmodifiedSizes: boolean;
  /** AutoScalingReplacingUpdate.WillReplace true */
  willReplace: boolean;
  /** supported keys present (for the mixed-policy message) */
  supported: string[];
  /** unsupported keys or fields present: `<attribute>.<key>[.<field>]` and what they need */
  unsupported: Array<{ key: string; need: string }>;
  /** AutoScalingRollingUpdate fields the bridge maps (refused fields removed), when the key is present */
  rolling?: Record<string, any>;
  /** AutoScalingInstanceRefresh body, when the key is present */
  refresh?: Record<string, any>;
}

/** AutoScalingRollingUpdate fields: mapped to rolling_update, or refused until a later cfncompat resource (RFC 009 §7) */
const ROLLING_FIELDS: Record<string, { need?: string }> = {
  MaxBatchSize: {}, MinInstancesInService: {}, PauseTime: {}, SuspendProcesses: {}, WaitOnResourceSignals: {},
  MinSuccessfulInstancesPercent: { need: 'cfn-signal support (cfncompat RFC 008; cfncompat_autoscaling_update_policy v1 has no signal fields)' },
  MinActiveInstancesPercent: { need: 'a faithful translation, deferred to the signal work (cfncompat RFC 009 §7, open tracking item 2)' },
};
const WAIT_ON_SIGNALS_NEED = 'cfn-signal support (cfncompat RFC 008; PauseTime is then the signal timeout; cfncompat_autoscaling_update_policy v1 has no signal fields)';
/** AutoScalingInstanceRefresh fields (CloudFormation UpdatePolicy reference) */
export const REFRESH_FIELDS = ['Strategy', 'Preferences'];
export const REFRESH_PREFERENCES = ['MinHealthyPercentage', 'MaxHealthyPercentage', 'InstanceWarmup', 'SkipMatching', 'CheckpointPercentages',
  'CheckpointDelay', 'BakeTime', 'AlarmSpecification', 'ScaleInProtectedInstances', 'StandbyInstances'];

/** validate the policy attributes of one resource; a key CloudFormation does not define for the type is an error */
export function planPolicies(type: string, def: any, where: string): PolicyPlan {
  const plan: PolicyPlan = { ignoreUnmodifiedSizes: false, willReplace: false, supported: [], unsupported: [] };
  for (const attr of ['UpdatePolicy', 'CreationPolicy'] as const) {
    const body = def[attr];
    if (body === undefined) { continue; }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) { throw new Error(`[cdktn-bridge] ${where}: ${attr} is not an object`); }
    for (const [key, v] of Object.entries<any>(body)) {
      const rule = RULES[attr][key];
      if (!rule || !rule.types.includes(type)) { throw new Error(`[cdktn-bridge] ${where}: ${attr}.${key} is not a CloudFormation ${attr} key for ${type}`); }
      if (rule.need) { plan.unsupported.push({ key: `${attr}.${key}`, need: rule.need }); continue; }
      plan.supported.push(`${attr}.${key}`);
      if (key === 'AutoScalingScheduledAction') { plan.ignoreUnmodifiedSizes = cfnTrue(v?.IgnoreUnmodifiedGroupSizeProperties); }
      if (key === 'AutoScalingReplacingUpdate') { plan.willReplace = cfnTrue(v?.WillReplace); }
      if (key === 'AutoScalingRollingUpdate') { plan.rolling = rollingFields(v, where, plan); }
      if (key === 'AutoScalingInstanceRefresh') { plan.refresh = refreshFields(v, where); }
    }
  }
  if (def.CreationPolicy?.AutoScalingCreationPolicy !== undefined && def.CreationPolicy?.ResourceSignal === undefined) {
    throw new Error(`[cdktn-bridge] ${where}: CreationPolicy.AutoScalingCreationPolicy without CreationPolicy.ResourceSignal: its percentage counts `
      + 'ResourceSignal.Count signals, and without a ResourceSignal nothing waits (what CloudFormation does with it alone is not documented)');
  }
  if (plan.rolling && plan.refresh) {
    throw new Error(`[cdktn-bridge] ${where}: UpdatePolicy has both AutoScalingRollingUpdate and AutoScalingInstanceRefresh: CloudFormation fails the stack update with both`);
  }
  if (plan.refresh && plan.willReplace) {
    throw new Error(`[cdktn-bridge] ${where}: UpdatePolicy has AutoScalingInstanceRefresh and AutoScalingReplacingUpdate WillReplace true: `
      + 'CloudFormation documents precedence only between ReplacingUpdate and RollingUpdate, so the bridge does not choose one');
  }
  return plan;
}

const isObj = (x: any) => x != null && typeof x === 'object' && !Array.isArray(x);

/** the mapped AutoScalingRollingUpdate fields; refused fields go to plan.unsupported (an error, or a loss with the opt-in) */
function rollingFields(v: any, where: string, plan: PolicyPlan): Record<string, any> {
  if (v === undefined || v === null) { return {}; }
  if (!isObj(v)) { throw new Error(`[cdktn-bridge] ${where}: UpdatePolicy.AutoScalingRollingUpdate is not an object`); }
  const out: Record<string, any> = {};
  for (const [f, x] of Object.entries<any>(v)) {
    const rule = ROLLING_FIELDS[f];
    if (!rule) { throw new Error(`[cdktn-bridge] ${where}: UpdatePolicy.AutoScalingRollingUpdate.${f} is not a CloudFormation AutoScalingRollingUpdate field`); }
    const at = `UpdatePolicy.AutoScalingRollingUpdate.${f}`;
    if (f === 'WaitOnResourceSignals') {
      if (x === true) { plan.unsupported.push({ key: at, need: WAIT_ON_SIGNALS_NEED }); }
      continue; // false: CloudFormation's default, nothing to map
    }
    if (rule.need) { plan.unsupported.push({ key: at, need: rule.need }); continue; }
    out[f] = x;
  }
  return out;
}

/** the AutoScalingInstanceRefresh body, every key checked against CloudFormation's fields */
function refreshFields(v: any, where: string): Record<string, any> {
  if (!isObj(v)) { throw new Error(`[cdktn-bridge] ${where}: UpdatePolicy.AutoScalingInstanceRefresh is not an object`); }
  for (const f of Object.keys(v)) {
    if (!REFRESH_FIELDS.includes(f)) { throw new Error(`[cdktn-bridge] ${where}: UpdatePolicy.AutoScalingInstanceRefresh.${f} is not a CloudFormation AutoScalingInstanceRefresh field`); }
  }
  if (v.Preferences !== undefined) {
    if (!isObj(v.Preferences)) { throw new Error(`[cdktn-bridge] ${where}: UpdatePolicy.AutoScalingInstanceRefresh.Preferences is not an object`); }
    for (const f of Object.keys(v.Preferences)) {
      if (!REFRESH_PREFERENCES.includes(f)) { throw new Error(`[cdktn-bridge] ${where}: UpdatePolicy.AutoScalingInstanceRefresh.Preferences.${f} is not a CloudFormation instance refresh preference`); }
    }
  }
  return v;
}

/** the synth error for unsupported keys (message names policy, resource and the planned cfncompat resource) */
export function unsupportedMessage(where: string, type: string, plan: PolicyPlan): string {
  const list = plan.unsupported.map(u => (u.need.startsWith('no planned') ? `${u.key} has ${u.need}` : `${u.key} needs ${u.need}, which is not built yet`)).join('; ');
  const others = plan.supported.filter(k => !plan.unsupported.some(u => u.key.startsWith(`${k}.`)));
  const mixed = others.length ? ` (the supported ${others.join(', ')} on the same resource does not make it pass)` : '';
  return `[cdktn-bridge] ${where}: ${type} ${list}: not supported${mixed}. `
    + `Context "${DROP_UNSUPPORTED_POLICIES_CONTEXT}": true drops it as a recorded loss`;
}

/** what dropping a key loses, for the report */
export function dropLoss(lid: string, key: string, need: string): string {
  const what: Record<string, string> = {
    'UpdatePolicy.AutoScalingRollingUpdate.WaitOnResourceSignals': 'the roll does not wait for cfn-signal; a PauseTime, which CloudFormation then uses as the signal timeout, is sent as instance warmup (every instance waits the full time)',
    'UpdatePolicy.AutoScalingRollingUpdate.MinSuccessfulInstancesPercent': 'no minimum-successful-instances check on the roll (it counts cfn-signals)',
    'UpdatePolicy.AutoScalingRollingUpdate.MinActiveInstancesPercent': 'no minimum-InService success criterion on the roll; the refresh fails only on its own terms',
    'UpdatePolicy.CodeDeployLambdaAliasUpdate': 'the alias repoints at once: no CodeDeploy traffic shifting, hooks or rollback',
    'CreationPolicy.ResourceSignal': 'nothing waits for cfn-signal; cfn-init/cfn-signal lines in user data still address a CloudFormation stack that does not exist',
    'CreationPolicy.AutoScalingCreationPolicy': 'no minimum-successful-instances check on create or replacement',
  };
  return `${lid} ${key} dropped (context ${DROP_UNSUPPORTED_POLICIES_CONTEXT}; ${need.startsWith('no planned') ? 'has' : 'needs'} ${need}): ${what[key] ?? 'its behaviour is not reproduced'}`;
}

/** properties whose change makes CloudFormation replace a group with AutoScalingReplacingUpdate (rolling-update design §5) */
export const REPLACE_TRIGGERS = ['LaunchConfigurationName', 'LaunchTemplate', 'VPCZoneIdentifier', 'PlacementGroup'];

/**
 * Resources replaced with the group: their createOnly property (cdktn-io/awscc 1.111.0 schema) refers to it. `named`: a createOnly
 * name unique beyond the group, which cannot exist twice while create_before_destroy overlaps old and new.
 */
export const ASG_DEPENDENTS: Record<string, { path: string[]; named?: string }> = {
  'AWS::ECS::CapacityProvider': { path: ['AutoScalingGroupProvider', 'AutoScalingGroupArn'], named: 'Name' },
  'AWS::AutoScaling::LifecycleHook': { path: ['AutoScalingGroupName'] },
  'AWS::AutoScaling::WarmPool': { path: ['AutoScalingGroupName'] },
  'AWS::AutoScaling::ScalingPolicy': { path: ['AutoScalingGroupName'] },
  'AWS::AutoScaling::ScheduledAction': { path: ['AutoScalingGroupName'] },
};

/** ASG size attributes that a scheduled action changes (rolling-update design §3 ScheduledAction) */
export const SIZE_ATTRIBUTES = ['min_size', 'max_size', 'desired_capacity'];
