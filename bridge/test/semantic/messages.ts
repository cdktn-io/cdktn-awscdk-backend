/**
 * Refusals, losses and warnings by category. A message's prose may change freely; what a test compares is its category
 * and the names in it (named groups below: construct path, logical id, property, inputs, addresses).
 *
 * This table is the only place in the probes that knows the wording. A message no entry matches is compared as its full
 * text, so new wording is reported, never ignored: extend the entry, or add one for a new message. Keep each pattern to
 * the few words that tell the message from the others. A group ending in `_s` is a comma-separated list, compared in any
 * order; one ending in `_m` is a list of messages on policies; `because` is a message itself.
 */
const AT = String.raw`(?<at>[^\s():]+)(?: \((?<lid>[^()\s]+)\))?`; // construct path (logical id)
const LID = String.raw`(?<lid>\S+)`;
const NESTED_PARENS = String.raw`(?:[^()]|\([^()]*\))*`;

const table: Array<[category: string, pattern: RegExp | string]> = [
  // ---- conditions, mappings, rules, parameters
  ['condition-deploy-time', `^${AT}.*?: (?<kind>resource|output) Condition (?<condition>\\S+) depends on deploy-time values \\((?<inputs_s>${NESTED_PARENS})\\)`],
  ['reference-to-absent', /reference to (?<ref>\S+), which Condition (?<condition>\S+) removes/],
  ['if-in-json-document', /^(?<type>\S+) property (?<property>\S+): a deploy-time Fn::If inside a JSON document/],
  ['rule-false', /^Rule (?<lid>\S+) \((?<at>\S+)\) assertion (?<assertion>\d+) is false at synth: (?<description>.*) \(/],
  ['rule-not-mapped', /^Rule (?<lid>\S+) \((?<at>\S+)\) assertion (?<assertion>\d+) \("(?<description>.*)"\) not mapped: it reads (?<inputs_s>[^;]+)/],
  ['intrinsic-unsupported', /intrinsic (?<intrinsic>\S+) is not supported \(at (?<at>[^)]+)\)/],
  ['raw-intrinsic', /^raw CloudFormation intrinsic in (?<property>\S+): (?<value>.*)$/],
  ['raw-sub-lowered', /^raw Fn::Sub .* at (?<property>\S+) lowered/],
  ['parameter-without-value', /^nested stack (?<at>\S+): parameter (?<parameter>\S+) has no value/],
  ['parameter-type-not-validated', /^Parameter (?<parameter>\S+) type (?<type>\S+) rendered as (?<as>\S+) /],
  ['no-attribute', /^Fn::GetAtt (?<attribute>\S+): no awscc attribute/],
  // ---- resources and properties
  ['unknown-property', `^${AT}: .*property (?<property>\\S+): unknown property`],
  ['unknown-resource-key', `^${AT}: unknown resource key (?<key>\\S+)`],
  ['duplicate-address', /^two elements render as (?<address>\S+): (?<a>\S+) and (?<b>\S+)/],
  ['folded-reference', /^(?<ref>\S+): a folded CfnJson has only/],
  ['cfnjson-folded', `^${LID} Custom::AWSCDKCfnJson folded`],
  ['cfnjson-provider-not-emitted', `^${LID} (?<type>\\S+) of the CfnJson provider not emitted`],
  ['no-service-token', `^${AT}: custom resource without ServiceToken`],
  ['service-timeout-range', `^${AT}: ServiceTimeout (?<value>\\d+) outside (?<range>\\S+)$`],
  ['name-generated', `^${LID} (?<property>\\S+) set to (?<value>\\S+): .* generates no name for (?<type>[\\w:]+)`],
  ['stack-name-generated', `^${LID} stack_name set to (?<value>\\S+)`],
  ['key-alias', `^${LID} (?<property>\\S+) read as (?<as>\\S+) \\(`],
  ['read-back-form', `^${LID} (?<property>.+?) written as (?<form>.+), the form Cloud Control reads back`],
  ['bucket-added', /^bridge-owned bucket (?<bucket>\S+) added/],
  ['cloudformation-in-deploy-path', `^${AT}: AWS::CloudFormation::Stack .*stays (?<type>awscc_\\w+)`],
  ['region-option-ignored', /region option (?<option>\S+) ignored: (?<at>\S+) .*region (?<region>[a-z0-9-]+),/],
  // ---- tags
  ['tags-single-token', `^${AT}: its tags are a single token.*stack tags (?<tags_s>.+)$`],
  ['tag-key-clash', `^${AT}: a deploy-time tag item can set the stack tag key (?<tag>[^,]+),`],
  ['tags-not-applied', `^${AT}: stack tags (?<tags_s>.+) not applied`],
  // ---- removal policy
  ['policy-forgets', `^${LID} DeletionPolicy=(?<deletion>\\w+)(?:, UpdateReplacePolicy=(?<replace>\\w+))? mapped to lifecycle\\.destroy = false`],
  ['policy-prevents-destroy', `^${LID} (?<policy>\\w+)=(?<value>\\w+) approximated as lifecycle\\.prevent_destroy`],
  ['policy-of-nested-stack-dropped', `^${LID} (?<policy>\\w+)=(?<value>\\w+) of the flattened nested stack (?:dropped|not applied(?:: (?<type>\\S+) does not support Snapshot)?)`],
  ['replace-policy-dropped', `^${LID} UpdateReplacePolicy=(?<value>\\w+) without a retaining DeletionPolicy .*dropped`],
  ['policy-dropped', `^${LID} (?<policy>\\w+)=(?<value>\\w+) has no Terraform equivalent: dropped`],
  ['snapshot-unsupported', `^${LID} DeletionPolicy=Snapshot: (?<type>\\S+) does not support Snapshot`],
  ['needs-tool-version', /^\[(?<at>\S+)\] The (?<feature>.+?) requires (?<tool>terraform|opentofu) (?<needs>\S+), but the project targets \w+ (?<targets>.+?)\. /],
  ['forget-needs-targets', /^(?:\[\S+\] )?lifecycle destroy = false is how retainPolicy 'forget'/],
  // ---- outputs, cross-stack
  ['output-dropped', /^Output (?<output>\S+) dropped: Condition (?<condition>\S+) depends on deploy-time/],
  ['export-name-deploy-time', /^Output (?<output>\S+): its export name is only known at deploy/],
  ['unknown-export', /^(?<at>\S+): Fn::ImportValue (?<export>\S+): no stack of this app/],
  ['ambiguous-export', /^(?<at>\S+): Fn::ImportValue (?<export>\S+): exported by (?<producers>.+), all in (?<env>account \S+ region \S+)/],
  ['circular-imports', /^(?<at>\S+) imports (?<export>\S+) from (?<producer>\S+), .*imports (?<other>\S+)\): a circular dependency/],
  ['backend-not-readable', /^(?<at>\S+) reading (?<what>.+): the producer stack (?<producer>\S+) uses the Terraform backend "(?<backend>\w+)"/],
  ['cross-account', /^(?<at>\S+) references a stack in another account/],
  ['cross-stage', /^You cannot have a dependency from '(?<at>[^']+)' .* to '(?<producer>[^']+)' .*cross stage/],
  ['producer-in-other-assembly', /^reads outputs of (?<producer>\S+), which is in another Stage/],
  ['dependency-not-recorded', /^reads outputs of (?<producer>\S+), on which aws-cdk recorded no stack dependency/],
  // ---- synthesizers, pipelines
  ['synthesizer-prop-refused', /^(?<at>\S+) passes synthesizer (?<synthesizer>\w+) with (?<props_s>.+?), which the cdktn backend cannot honour/],
  ['synthesizer-refused', /^(?<at>\S+) passes synthesizer (?<synthesizer>\w+), which is not supported/],
  ['synthesizer-props-honoured', /^explicit (?<synthesizer>\w+): (?<props_s>.+) honoured/],
  ['synthesizer-default-destinations', /^explicit (?<synthesizer>\w+): default asset destinations/],
  ['synthesizer-props-dropped', /^explicit (?<synthesizer>\w+): (?<props_s>.+) dropped/],
  ['stage-in-pipeline', /^(?<at>\S+) is passed to a pipeline's addStage, .*its stacks \((?<stacks>[^)]+)\)/],
  ['self-mutation', /^(?<at>\S+) has selfMutation on/],
  ['local-state-in-pipeline', /^(?<at>\S+) is deployed by the pipeline step (?<step>\S+) but has the local backend/],
  ['self-update-not-first', /^(?<at>\S+): add the self-update wave before the other waves \((?<waves_s>[^)]+)\)/],
  ['cli-required', /^TerraformDeployStep (?<step>\S+): (?<props>.+) are required/],
  // ---- update policies
  ['policies-dropped', `^${LID} (?<policy>[\\w.]+) dropped \\(context (?<context>[^;]+); (?<because>.*)\\): `],
  ['policy-unsupported', `^${AT}: \\S+ (?<needs_m>UpdatePolicy\\.\\S+ (?:needs|has no planned) .*?): not supported(?: \\(the supported (?<supported_s>.+?) on the same)?`],
  ['needs-signals', /^(?<policy>UpdatePolicy\.\S+) needs cfn-signal support/],
  ['needs-translation', /^(?<policy>UpdatePolicy\.\S+) needs a faithful translation/],
  ['needs-resource', /^(?<policy>UpdatePolicy\.\S+) needs (?<resource>cfncompat_\w+)/],
  ['no-planned-resource', /^(?<policy>UpdatePolicy\.\S+) has no planned cfncompat resource/],
  ['policy-key-unknown', `^${AT}: (?<policy>\\S+) is not a CloudFormation (?<what>.+)$`],
  ['policy-conflict', `^${AT}: UpdatePolicy has (?:both )?(?<policies>AutoScaling\\w+ and AutoScaling\\w+)`],
  ['policy-deploy-time', `^(?:${AT}: )?(?<policy>[\\w.]+) depends on deploy-time values \\((?<inputs_s>${NESTED_PARENS})\\)`],
  ['policy-not-boolean', `^${AT}: (?<policy>\\S+) is (?<value>.+): not a CloudFormation boolean`],
  ['creation-policy-without-signal', `^${AT}: (?<policy>\\S+) without CreationPolicy\\.ResourceSignal`],
  ['replacing-update', `^${LID} UpdatePolicy\\.AutoScalingReplacingUpdate approximated: create_before_destroy \\+ replace_triggered_by (?<trigger>\\S+) over (?<properties_s>[^;.]+)(?:; replaced with it \\(create_before_destroy\\): (?<also_s>[^.]+))?\\.`],
  ['replacing-named-dependent', `^${AT}: (?<type>\\S+) has an explicit (?<property>\\S+) and is replaced with Auto Scaling group (?<group>\\S+)`],
  ['replacing-named-group', `^${AT}: Auto Scaling group \\S+ has an explicit AutoScalingGroupName "?(?<name>[^" ]*)"? and`],
  ['rolling-update', `^${LID} (?<policy>UpdatePolicy\\.\\w+) approximated: (?<by>\\S+) rolls the instances .*?(?<form>launch configuration|carrying the launch template|carrying the mixed instances policy)`],
  ['rolling-superseded', `^${LID} (?<policy>UpdatePolicy\\.\\w+) not mapped: (?<by>\\w+) WillReplace true takes precedence`],
  ['mixed-instances-roll-trigger', `^${LID} MixedInstancesPolicy is a roll trigger here \\((?<trigger>.+?)\\)`],
  ['mixed-instances-not-a-trigger', `^${LID} MixedInstancesPolicy is not a replacement trigger`],
  ['sizes-ignored', `^${LID} UpdatePolicy\\.AutoScalingScheduledAction: ignore_changes on (?<attributes_s>.+) because ScheduledAction (?<action>.+) targets the group`],
  ['scheduled-action-elsewhere', /^ScheduledAction (?<action>\S+) targets Auto Scaling group (?<lid>\S+) of stack (?<stack>[^\s:]+)/],
  ['in-place-instead-of-replace', `^${LID} (?<policy>UpdatePolicy\\.\\w+) (?:absent or false|depends on deploy-time values \\((?<inputs_s>${NESTED_PARENS})\\), so it may be false)`],
  ['launch-template-version', `^${AT}: (?<property>\\S+) is (?<value>\\$\\w+|GetAtt [\\w.]+): `],
  ['launch-template-ssm-alias', `^${AT}: launch template (?<template>\\S+) takes its AMI from an SSM parameter at launch \\((?<alias>[^)]+)\\)`],
  // ---- signals
  ['signal-wait', `^${LID} CreationPolicy\\.ResourceSignal approximated: (?<wait>\\S+) waits for cfn-signal .*?\\(user data of (?<holders_s>[^)]+)\\)`],
  ['wait-condition', `^${LID} AWS::CloudFormation::WaitCondition approximated`],
  ['init-inlined', `^${LID} Metadata\\.AWS::CloudFormation::Init inlined into the user data of (?<holders_s>.+) \\(cfn-init reads (?<file>[^)]+)\\)`],
  ['metadata-dropped', `^${LID} (?<metadata>Metadata\\.\\S+) dropped$`],
  ['nothing-signals', `^${AT}: CreationPolicy\\.ResourceSignal, but no cfn-signal`],
  ['user-data-too-large', `^${AT}: user data of \\S+ would be (?<bytes>\\d+) bytes(?: plus (?<unknown>\\d+) value\\(s\\) known only at deploy)?.*?\\(limit (?<limit>\\d+) bytes`],
  ['user-data-near-limit', `^${AT}: user data of \\S+ is (?<bytes>\\d+) bytes .*?(?<unknown>\\d+) value\\(s\\) known only at deploy: within`],
  ['line-left-unchanged', `^${AT}: user data line "(?<line>.*?)" left unchanged: (?<resource>\\S+) has no CreationPolicy`],
  ['line-not-rewritten', `^${AT}: user data line "(?<line>.*?)": (?<helper>\\S+?)(?: for (?<target>\\S+))? cannot be rewritten: (?<reason>Windows user data|unrecognised option \\S+|its --resource is not a literal|its --stack "\\w+" is not this stack|the line continues|a heredoc)(?:.*(?<kept>left unchanged))?`],
  ['user-data-nested', `^${AT}: user data names cfn-signal or cfn-init inside a nested value(?:.*(?<kept>left unchanged))?`],
  ['user-data-not-literal', `^${AT}: user data names cfn-signal or cfn-init but is not Fn::Base64 over literal(?:.*(?<kept>left unchanged)(?:: it names only (?<names_s>\\w+(?:, \\w+)*), neither)?)?`],
  ['signal-generation-without', `^${AT}: (?<property>\\w+) left out of the signal handle's generation: it depends on (?<holder>[^\\s,]+),`],
  ['signal-timeout-range', `^${AT}: (?<property>\\S+) is (?<value>\\d+ s): outside (?<range>[\\d-]+)`],
  ['signal-timeout-deploy-time', `^${AT}: (?<property>\\S+) is .*: not an ISO 8601 duration`],
  ['signal-count', `^${AT}: (?<property>\\S+) is (?<value>\\d+): .*need at least 1`],
  ['wait-handle-not-a-ref', `^${AT}: Handle is not a Ref to a (?<type>\\S+) of this stack`],
  ['wait-condition-policy-and-handle', `^${AT}: AWS::CloudFormation::WaitCondition with both a CreationPolicy and Handle`],
  ['wait-condition-ref', /^reference to (?<ref>\S+): AWS::CloudFormation::WaitCondition maps only GetAtt Data/],
];
const categories = table.map(([category, p]) => ({ category, pattern: typeof p === 'string' ? new RegExp(p, 's') : p }));

export type Message = { '(message)': string } & Record<string, unknown>;
const PREFIX = /^(?:Resolution error: )?\[cdktn-bridge\] (?:cdktn:awscc: )?/;
/** a nested stack's report entries, which the signal probes prefix with its path */
const OF_NESTED = /^(?<nested>[\w/]+): (?=\S+ )/;

/** the category and names of a message; the text itself when no category matches */
export function classify(text: string): Message | string {
  const body = text.replace(PREFIX, '');
  for (const { category, pattern } of categories) {
    const m = pattern.exec(body);
    if (!m) { continue; }
    const facts = Object.entries(m.groups ?? {}).filter(([, v]) => v !== undefined).map(([k, v]) => [k.replace(/_[sm]$/, ''),
      k.endsWith('_s') ? { '(set)': v.split(/, (?![^(]*\))/) } : k.endsWith('_m') ? v.split(/; (?=UpdatePolicy\.)/).map(classify) : k === 'because' ? classify(v) : v]);
    return { '(message)': category, ...Object.fromEntries(facts) };
  }
  const nested = OF_NESTED.exec(body);
  const rest = nested ? classify(body.slice(nested[0].length)) : undefined;
  return rest && typeof rest !== 'string' ? { ...rest, nested: nested!.groups!.nested } : text;
}

/** the lines of an error that say something: aws-cdk and cdktn wrap validation errors in a frame */
export function classifyError(message: string): Message | string | Array<Message | string> {
  const lines = message.split('\n').map(l => l.trim()).filter(l => l && !/^(Validation failed|If you wish)/.test(l)).map(classify);
  return lines.length === 1 ? lines[0] : lines;
}

/** true when `message` has the category and those names */
export function isMessage(message: unknown, category: string, names: Record<string, unknown> = {}): boolean {
  const m = message as Message;
  return !!m && typeof m === 'object' && m['(message)'] === category
    && Object.entries(names).every(([k, v]) => JSON.stringify(m[k]) === JSON.stringify(Array.isArray(v) ? { '(set)': v } : v));
}
