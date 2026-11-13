/**
 * CloudFormation UpdatePolicy / CreationPolicy: which (attribute, key, resource type) the bridge maps, which need a
 * planned cfncompat resource (research: cfncompat-rolling-update-design.md, cfncompat-signal-design.md), and the
 * opt-in that drops the latter as a recorded loss. Emission lives in materialize.ts (StackBridge.applyPolicies).
 */

/** context key: `true` drops a policy (or a WaitCondition resource) that needs an unbuilt cfncompat resource, as a loss */
export const DROP_UNSUPPORTED_POLICIES_CONTEXT = '@cdktn/bridge:dropUnsupportedPolicies';

const ASG = 'AWS::AutoScaling::AutoScalingGroup';
const SIGNAL = 'cfncompat_wait_condition_handle + cfncompat_wait_condition (signal design)';
const ROLLING = 'cfncompat_autoscaling_update_policy (rolling-update design)';

/** how the bridge treats one policy key: `need` set = unsupported (the planned cfncompat resource, or none planned) */
interface KeyRule { types: string[]; need?: string }
const RULES: Record<'UpdatePolicy' | 'CreationPolicy', Record<string, KeyRule>> = {
  UpdatePolicy: {
    AutoScalingScheduledAction: { types: [ASG] },
    AutoScalingReplacingUpdate: { types: [ASG] },
    EnableVersionUpgrade: { types: ['AWS::OpenSearchService::Domain', 'AWS::Elasticsearch::Domain'] },
    UseOnlineResharding: { types: ['AWS::ElastiCache::ReplicationGroup'] },
    AutoScalingRollingUpdate: { types: [ASG], need: ROLLING },
    AutoScalingInstanceRefresh: { types: [ASG], need: ROLLING },
    CodeDeployLambdaAliasUpdate: { types: ['AWS::Lambda::Alias'], need: 'cfncompat_codedeploy_lambda_alias_update (rolling-update design, phase 2)' },
    StartFleet: { types: ['AWS::AppStream::Fleet'], need: 'no planned cfncompat resource (non-goal of the rolling-update design)' },
  },
  CreationPolicy: {
    ResourceSignal: { types: ['AWS::EC2::Instance', ASG], need: SIGNAL },
    AutoScalingCreationPolicy: { types: [ASG], need: 'cfncompat_wait_condition with target.min_successful_instances_percent (signal design)' },
    StartFleet: { types: ['AWS::AppStream::Fleet'], need: 'no planned cfncompat resource (non-goal of the signal design)' },
  },
};

/** CloudFormation types the signal design replaces with cfncompat resources */
export const WAIT_CONDITION_TYPES: Record<string, string> = {
  'AWS::CloudFormation::WaitCondition': 'cfncompat_wait_condition (signal design)',
  'AWS::CloudFormation::WaitConditionHandle': 'cfncompat_wait_condition_handle (signal design)',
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
  /** unsupported keys present: `<attribute>.<key>` and what they need */
  unsupported: Array<{ key: string; need: string }>;
}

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
    }
  }
  return plan;
}

/** the synth error for unsupported keys (message names policy, resource and the planned cfncompat resource) */
export function unsupportedMessage(where: string, type: string, plan: PolicyPlan): string {
  const list = plan.unsupported.map(u => (u.need.startsWith('no planned') ? `${u.key} has ${u.need}` : `${u.key} needs ${u.need}, which is not built yet`)).join('; ');
  const mixed = plan.supported.length ? ` (the supported ${plan.supported.join(', ')} on the same resource does not make it pass)` : '';
  return `[cdktn-bridge] ${where}: ${type} ${list}: not supported${mixed}. `
    + `Context "${DROP_UNSUPPORTED_POLICIES_CONTEXT}": true drops it as a recorded loss`;
}

/** what dropping a key loses, for the report */
export function dropLoss(lid: string, key: string, need: string): string {
  const what: Record<string, string> = {
    'UpdatePolicy.AutoScalingRollingUpdate': 'instances are not rolled when the launch template or subnets change (Cloud Control updates the group in place; running instances keep the old template)',
    'UpdatePolicy.AutoScalingInstanceRefresh': 'no instance refresh when the launch template changes (running instances keep the old template)',
    'UpdatePolicy.CodeDeployLambdaAliasUpdate': 'the alias repoints at once: no CodeDeploy traffic shifting, hooks or rollback',
    'CreationPolicy.ResourceSignal': 'nothing waits for cfn-signal; cfn-init/cfn-signal lines in user data still address a CloudFormation stack that does not exist',
    'CreationPolicy.AutoScalingCreationPolicy': 'no minimum-successful-instances check on create or replacement',
  };
  return `${lid} ${key} dropped (context ${DROP_UNSUPPORTED_POLICIES_CONTEXT}; ${need.startsWith('no planned') ? 'has' : 'needs'} ${need}): ${what[key] ?? 'its behaviour is not reproduced'}`;
}

/** properties whose change makes CloudFormation replace a group with AutoScalingReplacingUpdate (rolling-update design §5) */
export const REPLACE_TRIGGERS = ['LaunchConfigurationName', 'LaunchTemplate', 'VPCZoneIdentifier', 'PlacementGroup'];

/**
 * Resources replaced with the group: their createOnly property (awscc 1.109 schema) refers to it. `named`: a createOnly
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
