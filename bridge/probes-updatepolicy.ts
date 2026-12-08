/**
 * UpdatePolicy / CreationPolicy probes (policies.ts). Usage: tsx probes-updatepolicy.ts <src|copy-of-src> <outdir>
 * Each case builds a tiny app, synthesizes it and prints the expected outcome, then OK/ERROR plus what it checks: the
 * lifecycle of the Auto Scaling group and its dependents, the terraform_data replacement trigger, the
 * cfncompat_autoscaling_update_policy resource, the depends_on that wait for it, the cfncompat version pin when it is not
 * the default, and the policy losses and warnings of the bridge report. A line ending in `!! UNEXPECTED` differs from the stated expectation.
 * `validate-updatepolicy.sh` runs terraform/tofu validate on every case that synthesizes.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as codedeploy from 'aws-cdk-lib/aws-codedeploy';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as opensearch from 'aws-cdk-lib/aws-opensearchservice';
import * as elasticache from 'aws-cdk-lib/aws-elasticache';
import * as appstream from 'aws-cdk-lib/aws-appstream';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);
fs.mkdirSync(outRoot, { recursive: true });

const DROP = '@cdktn/bridge:dropUnsupportedPolicies';
const POLICY_LOSS = /UpdatePolicy|CreationPolicy|WaitCondition|dropped \(context|MixedInstancesPolicy/;
const POLICY_WARNING = /UpdatePolicy|AutoScalingGroupName|terraform-provider-awscc#3440/;
const LT = { '@aws-cdk/aws-autoscaling:generateLaunchTemplateInsteadOfLaunchConfig': true };

function run(name: string, expect: 'OK' | 'ERROR', build: (s: cdk.Stack) => void, context: Record<string, any> = {}) {
  const outdir = path.join(outRoot, name);
  fs.rmSync(outdir, { recursive: true, force: true });
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1' }), context: { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' }, ...context } });
  let line: string;
  let got: string;
  try {
    const s = new cdk.Stack(app, 'P');
    build(s);
    app.synth();
    got = 'OK';
    line = JSON.stringify(show(outdir, bridge.reportFor(s)));
  } catch (e: any) {
    got = 'ERROR';
    line = String(e.message).split('\n')[0].replace(/\$\{Token\[[^\]]+\]\}/g, '<token>').slice(0, 520);
  }
  console.log(`${name} expect ${expect} ${got} ${line}${got === expect ? '' : ' !! UNEXPECTED'}`);
}

/** the policy-relevant parts of the Terraform JSON: lifecycles, replacement triggers, policy losses */
function show(outdir: string, report: any) {
  const t = JSON.parse(fs.readFileSync(path.join(outdir, 'terraform', 'stacks', 'P', 'cdk.tf.json'), 'utf8'));
  const lifecycles: Record<string, any> = {};
  for (const [type, byName] of Object.entries<any>(t.resource ?? {})) {
    for (const [n, r] of Object.entries<any>(byName)) { if (r.lifecycle) { lifecycles[`${type}.${n}`] = r.lifecycle; } }
  }
  const triggers = Object.fromEntries(Object.entries<any>(t.resource?.terraform_data ?? {}).map(([n, r]) => [n, r.input]));
  const out: any = { lifecycles, triggers };
  const policies = t.resource?.cfncompat_autoscaling_update_policy;
  if (policies) {
    out.updatePolicies = policies;
    const waits: Record<string, any> = {};
    for (const [type, byName] of Object.entries<any>(t.resource ?? {})) {
      for (const [n, r] of Object.entries<any>(byName)) { if ((r.depends_on ?? []).some((d: string) => d.startsWith('cfncompat_autoscaling_update_policy.'))) { waits[`${type}.${n}`] = r.depends_on; } }
    }
    for (const [n, o] of Object.entries<any>(t.output ?? {})) { if (o.depends_on) { waits[`output.${n}`] = o.depends_on; } }
    out.waits = waits;
  }
  const pin = t.terraform?.required_providers?.cfncompat?.version;
  if (pin !== '0.4.0-dev') { out.cfncompatPin = pin; }
  out.losses = report.losses.filter((l: string) => POLICY_LOSS.test(l));
  const warnings = report.warnings.filter((w: string) => POLICY_WARNING.test(w));
  if (warnings.length) { out.warnings = warnings; }
  return out;
}

const vpcOf = (s: cdk.Stack) => new ec2.Vpc(s, 'Vpc', { maxAzs: 2, natGateways: 0, subnetConfiguration: [{ name: 'pub', subnetType: ec2.SubnetType.PUBLIC }] });
const asgOf = (s: cdk.Stack, props: Partial<autoscaling.AutoScalingGroupProps> = {}, vpc = vpcOf(s)) => new autoscaling.AutoScalingGroup(s, 'Asg', {
  vpc, instanceType: new ec2.InstanceType('t3.micro'), machineImage: new ec2.AmazonLinuxImage({ generation: ec2.AmazonLinuxGeneration.AMAZON_LINUX_2 }), ...props,
});
const cfn = (c: any) => c.node.defaultChild as cdk.CfnResource;

// ---- (ASG, AutoScalingScheduledAction): aws-cdk's default on every group
run('scheduled-default', 'OK', s => { asgOf(s); }); // nothing emitted, nothing recorded
run('scheduled-action-present', 'OK', s => { // ignore_changes on the sizes + a loss
  asgOf(s).scaleOnSchedule('Night', { schedule: autoscaling.Schedule.cron({ hour: '20', minute: '0' }), minCapacity: 0, maxCapacity: 0 });
});
run('scheduled-off-with-action', 'OK', s => { // IgnoreUnmodifiedGroupSizeProperties false: CloudFormation resets the sizes too
  asgOf(s, { ignoreUnmodifiedSizeProperties: false }).scaleOnSchedule('Night', { schedule: autoscaling.Schedule.cron({ hour: '20', minute: '0' }), minCapacity: 0 });
});

// ---- (ASG, AutoScalingReplacingUpdate)
run('replacing', 'OK', s => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() }); });
run('replacing-launch-template', 'OK', s => { // the launch template version becomes a hash of launch_template_data
  asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() });
}, { '@aws-cdk/aws-autoscaling:generateLaunchTemplateInsteadOfLaunchConfig': true });
run('replacing-ecs-capacity', 'OK', s => { // the ECS shape of 21 corpus apps: capacity provider + lifecycle hook replaced with the group
  const vpc = vpcOf(s);
  const cluster = new ecs.Cluster(s, 'Cluster', { vpc });
  const asg = asgOf(s, { machineImage: ecs.EcsOptimizedImage.amazonLinux2(), updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() }, vpc);
  cluster.addAsgCapacityProvider(new ecs.AsgCapacityProvider(s, 'Cp', { autoScalingGroup: asg }));
  asg.addLifecycleHook('Drain', { lifecycleTransition: autoscaling.LifecycleTransition.INSTANCE_TERMINATING });
});
// Q8: create_before_destroy and a warning (AlreadyExists at apply, as in CloudFormation)
run('replacing-named-asg', 'OK', s => { asgOf(s, { autoScalingGroupName: 'my-group', updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() }); });
run('replacing-named-capacity-provider', 'ERROR', s => {
  const vpc = vpcOf(s);
  const asg = asgOf(s, { machineImage: ecs.EcsOptimizedImage.amazonLinux2(), updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() }, vpc);
  new ecs.Cluster(s, 'Cluster', { vpc }).addAsgCapacityProvider(new ecs.AsgCapacityProvider(s, 'Cp', { autoScalingGroup: asg, capacityProviderName: 'my-cp' }));
});
run('replacing-will-replace-false', 'OK', s => { cfn(asgOf(s)).cfnOptions.updatePolicy = { autoScalingReplacingUpdate: { willReplace: false } }; });

// ---- (ASG, AutoScalingRollingUpdate) and (ASG, AutoScalingInstanceRefresh): cfncompat_autoscaling_update_policy
// launch configuration (aws-cdk's default without the flag): mode A, no desired configuration and no ignore_changes
run('rolling', 'OK', s => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() }); });
run('rolling-drop', 'OK', s => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() }); }, { [DROP]: true }); // nothing to drop: same as rolling
run('instance-refresh', 'OK', s => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.instanceRefresh({ strategy: autoscaling.InstanceRefreshStrategy.ROLLING }) }); });
run('instance-refresh-drop', 'OK', s => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.instanceRefresh({ strategy: autoscaling.InstanceRefreshStrategy.ROLLING }) }); }, { [DROP]: true });
// launch template: mode B, launch_template without version, ignore_changes on the group, the RFC's launch_template trigger
run('rolling-lt', 'OK', s => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() }); }, LT);
run('rolling-lt-fields', 'OK', s => { // every mapped RollingUpdate field
  asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate({ maxBatchSize: 2, minInstancesInService: 1, pauseTime: cdk.Duration.minutes(5), suspendProcesses: [autoscaling.ScalingProcess.HEALTH_CHECK, autoscaling.ScalingProcess.REPLACE_UNHEALTHY] }) });
}, LT);
run('rolling-lt-text-numbers', 'OK', s => { // numeric text as CloudFormation accepts it, WaitOnResourceSignals false (its default) mapped to nothing
  cfn(asgOf(s)).addOverride('UpdatePolicy.AutoScalingRollingUpdate', { MaxBatchSize: '3', MinInstancesInService: '1', WaitOnResourceSignals: 'false' });
}, LT);
run('rolling-mixed-instances', 'OK', s => { // mixed instances policy: mixed_instances_policy_json without the version, a trigger CloudFormation's list lacks (a loss)
  const vpc = vpcOf(s);
  const lt = new ec2.LaunchTemplate(s, 'Lt', { instanceType: new ec2.InstanceType('t3.micro'), machineImage: new ec2.AmazonLinuxImage({ generation: ec2.AmazonLinuxGeneration.AMAZON_LINUX_2 }) });
  new autoscaling.AutoScalingGroup(s, 'Asg', { vpc, updatePolicy: autoscaling.UpdatePolicy.rollingUpdate(), mixedInstancesPolicy: {
    launchTemplate: lt, instancesDistribution: { onDemandPercentageAboveBaseCapacity: 50 }, launchTemplateOverrides: [{ instanceType: new ec2.InstanceType('t3.small') }],
  } });
});
run('instance-refresh-lt-full', 'OK', s => { // every preference; the alarm refers to the group and is an input of the policy: it does not wait for the roll
  const asg = asgOf(s);
  const alarm = new cloudwatch.Alarm(s, 'Cpu', { metric: new cloudwatch.Metric({ namespace: 'AWS/EC2', metricName: 'CPUUtilization', dimensionsMap: { AutoScalingGroupName: asg.autoScalingGroupName } }), threshold: 90, evaluationPeriods: 1 });
  cfn(asg).cfnOptions.updatePolicy = { autoScalingInstanceRefresh: { strategy: 'Rolling', preferences: {
    minHealthyPercentage: 90, maxHealthyPercentage: 110, instanceWarmup: 300, skipMatching: false, checkpointPercentages: [50, 100], checkpointDelay: 600, bakeTime: 60,
    alarmSpecification: { alarms: [alarm.alarmName] }, scaleInProtectedInstances: 'Refresh', standbyInstances: 'Ignore',
  } } } as any;
}, LT);
run('refresh-alarm-dependson-group', 'OK', s => { // an input of the policy that also DependsOn the group: waits for the group only (no cycle)
  const asg = asgOf(s);
  const alarm = new cloudwatch.Alarm(s, 'Cpu', { metric: new cloudwatch.Metric({ namespace: 'AWS/EC2', metricName: 'CPUUtilization' }), threshold: 90, evaluationPeriods: 1 });
  alarm.node.addDependency(asg);
  cfn(asg).cfnOptions.updatePolicy = { autoScalingInstanceRefresh: { strategy: 'Rolling', preferences: { alarmSpecification: { alarms: [alarm.alarmName] } } } } as any;
}, LT);
run('rolling-dependents-wait', 'OK', s => { // resources, a DependsOn and an output that refer to the group wait for the roll; the lifecycle hook too
  const vpc = vpcOf(s);
  const cluster = new ecs.Cluster(s, 'Cluster', { vpc });
  const asg = asgOf(s, { machineImage: ecs.EcsOptimizedImage.amazonLinux2(), updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() }, vpc);
  cluster.addAsgCapacityProvider(new ecs.AsgCapacityProvider(s, 'Cp', { autoScalingGroup: asg }));
  asg.addLifecycleHook('Drain', { lifecycleTransition: autoscaling.LifecycleTransition.INSTANCE_TERMINATING });
  new s3.Bucket(s, 'After').node.addDependency(asg);
  new cdk.CfnOutput(s, 'GroupName', { value: asg.autoScalingGroupName });
}, LT);
run('rolling-scheduled-action', 'OK', s => { // Q5: ignore_changes on the sizes next to the template ignore, both losses
  asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() }).scaleOnSchedule('Night', { schedule: autoscaling.Schedule.cron({ hour: '20', minute: '0' }), minCapacity: 0 });
}, LT);
// refusals: signal-dependent fields name RFC 008, MinActiveInstancesPercent has no faithful translation; the opt-in drops them and maps the rest
const waitSignals = (s: cdk.Stack) => { cfn(asgOf(s)).addOverride('UpdatePolicy.AutoScalingRollingUpdate', { MaxBatchSize: 1, PauseTime: 'PT10M', WaitOnResourceSignals: true }); };
run('rolling-wait-signals', 'ERROR', waitSignals, LT);
run('rolling-wait-signals-drop', 'OK', waitSignals, { ...LT, [DROP]: true });
run('rolling-min-successful', 'ERROR', s => { cfn(asgOf(s)).addOverride('UpdatePolicy.AutoScalingRollingUpdate', { MinSuccessfulInstancesPercent: 75 }); }, LT);
const minActive = (s: cdk.Stack) => { cfn(asgOf(s)).addOverride('UpdatePolicy.AutoScalingRollingUpdate', { MaxBatchSize: 2, MinActiveInstancesPercent: 50 }); };
run('rolling-min-active', 'ERROR', minActive, LT);
run('rolling-min-active-drop', 'OK', minActive, { ...LT, [DROP]: true });
const includeShape = (s: cdk.Stack) => { // the corpus app cloudformation-include/integ.autoscaling-update-policy
  cfn(asgOf(s)).addOverride('UpdatePolicy.AutoScalingRollingUpdate', { MaxBatchSize: 2, MinInstancesInService: 1, MinSuccessfulInstancesPercent: 75, MinActiveInstancesPercent: 50, PauseTime: 'PT5M', SuspendProcesses: ['HealthCheck', 'ReplaceUnhealthy'], WaitOnResourceSignals: true });
};
run('rolling-include-shape', 'ERROR', includeShape, LT);
run('rolling-include-shape-drop', 'OK', includeShape, { ...LT, [DROP]: true });
run('asg-creation-policy', 'ERROR', s => { cfn(asgOf(s)).cfnOptions.creationPolicy = { autoScalingCreationPolicy: { minSuccessfulInstancesPercent: 50 } }; }); // names RFC 008
// launch template versions the provider refuses (no rollback with them)
run('rolling-lt-version-latest', 'ERROR', s => { cfn(asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() })).addOverride('Properties.LaunchTemplate.Version', '$Latest'); }, LT);
run('rolling-lt-version-default-getatt', 'ERROR', s => {
  const asg = asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() });
  const lt = asg.node.findChild('LaunchTemplate').node.defaultChild as ec2.CfnLaunchTemplate;
  cfn(asg).addOverride('Properties.LaunchTemplate.Version', lt.attrDefaultVersionNumber);
}, LT);
run('rolling-lt-version-literal', 'OK', s => { cfn(asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() })).addOverride('Properties.LaunchTemplate.Version', '3'); }, LT);
// an AMI taken from an SSM parameter at launch: Auto Scaling refuses AutoRollback for such templates (RFC 009 §4)
const ssmAlias = () => ec2.MachineImage.resolveSsmParameterAtLaunch('/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64');
run('rolling-lt-ssm-alias', 'ERROR', s => { asgOf(s, { machineImage: ssmAlias(), updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() }); }, LT);
run('refresh-mixed-ssm-alias', 'ERROR', s => {
  const lt = new ec2.LaunchTemplate(s, 'Lt', { instanceType: new ec2.InstanceType('t3.micro'), machineImage: ssmAlias() });
  new autoscaling.AutoScalingGroup(s, 'Asg', { vpc: vpcOf(s), updatePolicy: autoscaling.UpdatePolicy.instanceRefresh({ strategy: autoscaling.InstanceRefreshStrategy.ROLLING }),
    mixedInstancesPolicy: { launchTemplate: lt, launchTemplateOverrides: [{ instanceType: new ec2.InstanceType('t3.small') }] } });
});
run('replacing-lt-ssm-alias', 'OK', s => { asgOf(s, { machineImage: ssmAlias(), updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() }); }, LT); // no update policy resource: allowed
run('rolling-lt-by-name', 'OK', s => { // a template given by literal name: launch_template_name, the spec hashed as the trigger
  const asg = asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() });
  (asg.node.findChild('LaunchTemplate').node.defaultChild as ec2.CfnLaunchTemplate).launchTemplateName = 'my-lt';
  cfn(asg).addPropertyDeletionOverride('LaunchTemplate.LaunchTemplateId');
  cfn(asg).addPropertyOverride('LaunchTemplate.LaunchTemplateName', 'my-lt');
}, LT);
// numeric text, a numeric Version and boolean text in the mixed instances policy become the JSON types the provider decodes
run('rolling-mixed-text-numbers', 'OK', s => {
  const lt = new ec2.LaunchTemplate(s, 'Lt', { instanceType: new ec2.InstanceType('t3.micro'), machineImage: new ec2.AmazonLinuxImage({ generation: ec2.AmazonLinuxGeneration.AMAZON_LINUX_2 }) });
  const asg = new autoscaling.AutoScalingGroup(s, 'Asg', { vpc: vpcOf(s), updatePolicy: autoscaling.UpdatePolicy.rollingUpdate(), mixedInstancesPolicy: {
    launchTemplate: lt, instancesDistribution: { onDemandPercentageAboveBaseCapacity: 50 }, launchTemplateOverrides: [{ instanceType: new ec2.InstanceType('t3.small') }],
  } });
  cfn(asg).addPropertyOverride('MixedInstancesPolicy.InstancesDistribution.OnDemandBaseCapacity', '1');
  cfn(asg).addPropertyOverride('MixedInstancesPolicy.InstancesDistribution.SpotMaxPrice', 0.05);
  cfn(asg).addPropertyOverride('MixedInstancesPolicy.LaunchTemplate.Overrides', [
    { InstanceType: 't3.small', WeightedCapacity: 2 },
    { InstanceRequirements: { VCpuCount: { Min: '2', Max: '4' }, MemoryMiB: { Min: '4096' }, MemoryGiBPerVCpu: { Max: '4.5' }, RequireHibernateSupport: 'false', SpotMaxPricePercentageOverLowestPrice: '20' },
      LaunchTemplateSpecification: { LaunchTemplateId: lt.launchTemplateId, Version: 1 } },
  ]);
});
// shapes CloudFormation refuses or does not define
run('rolling-and-refresh', 'ERROR', s => { cfn(asgOf(s)).cfnOptions.updatePolicy = { autoScalingRollingUpdate: {}, autoScalingInstanceRefresh: { strategy: 'Rolling' } } as any; }, LT);
run('refresh-and-replacing', 'ERROR', s => { cfn(asgOf(s)).cfnOptions.updatePolicy = { autoScalingReplacingUpdate: { willReplace: true }, autoScalingInstanceRefresh: { strategy: 'Rolling' } } as any; }, LT);
run('rolling-unknown-field', 'ERROR', s => { cfn(asgOf(s)).addOverride('UpdatePolicy.AutoScalingRollingUpdate', { MaxBatch: 2 }); }, LT);
run('refresh-unknown-preference', 'ERROR', s => { cfn(asgOf(s)).addOverride('UpdatePolicy.AutoScalingInstanceRefresh', { Strategy: 'Rolling', Preferences: { AutoRollback: true } }); }, LT);

// ---- (Lambda::Alias, CodeDeployLambdaAliasUpdate)
const aliasApp = (s: cdk.Stack) => {
  const fn = new lambda.Function(s, 'Fn', { runtime: lambda.Runtime.NODEJS_20_X, handler: 'index.handler', code: lambda.Code.fromInline('exports.handler = async () => 1;') });
  const alias = new lambda.Alias(s, 'Live', { aliasName: 'live', version: fn.currentVersion });
  new codedeploy.LambdaDeploymentGroup(s, 'Dg', { alias, deploymentConfig: codedeploy.LambdaDeploymentConfig.ALL_AT_ONCE });
};
run('codedeploy-alias', 'ERROR', aliasApp);
run('codedeploy-alias-drop', 'OK', aliasApp, { [DROP]: true });

// ---- (EC2::Instance, ResourceSignal) and (ASG, ResourceSignal) with no cfn-signal line: nothing can signal (the mapped shapes: probes-signals.ts)
const instanceApp = (s: cdk.Stack) => {
  new ec2.Instance(s, 'Web', { vpc: vpcOf(s), instanceType: new ec2.InstanceType('t3.micro'), machineImage: ec2.MachineImage.latestAmazonLinux2023(), resourceSignalTimeout: cdk.Duration.minutes(5) });
};
run('instance-signal', 'ERROR', instanceApp);
run('instance-signal-drop', 'OK', instanceApp, { [DROP]: true });
run('asg-signal', 'ERROR', s => { asgOf(s, { signals: autoscaling.Signals.waitForAll({ timeout: cdk.Duration.minutes(5) }) }); });
run('asg-signal-drop', 'OK', s => { asgOf(s, { signals: autoscaling.Signals.waitForAll({ timeout: cdk.Duration.minutes(5) }) }); }, { [DROP]: true });

// ---- WaitCondition types (L1 only): mapped to cfncompat_wait_condition(_handle) (cfncompat RFC 008)
const waitApp = (s: cdk.Stack) => {
  const h = new cdk.CfnWaitConditionHandle(s, 'Handle');
  new cdk.CfnWaitCondition(s, 'Wait', { handle: h.ref, timeout: '300', count: 1 });
};
run('wait-condition', 'OK', waitApp);
run('wait-condition-drop', 'OK', waitApp, { [DROP]: true }); // mapped: the drop context no longer applies
run('wait-handle-drop-referenced', 'OK', s => { // mapped: the output's Ref is the handle URL (sensitive)
  new cdk.CfnOutput(s, 'Url', { value: new cdk.CfnWaitConditionHandle(s, 'Handle').ref });
}, { [DROP]: true });
run('wait-handle-drop-unreferenced', 'OK', s => { new cdk.CfnWaitConditionHandle(s, 'Handle'); new s3.Bucket(s, 'B'); }, { [DROP]: true });

// ---- mixed: a supported and an unsupported policy on one resource
const mixed = (s: cdk.Stack) => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.replacingUpdate(), signals: autoscaling.Signals.waitForMinCapacity({ timeout: cdk.Duration.minutes(5) }) }); };
run('mixed-replacing-signal', 'ERROR', mixed);
run('mixed-replacing-signal-drop', 'OK', mixed, { [DROP]: true }); // the signal wait is dropped, the replacement still mapped
run('mixed-rolling-replacing', 'OK', s => { // WillReplace true takes precedence over RollingUpdate (CloudFormation): replaced, a warning
  cfn(asgOf(s)).cfnOptions.updatePolicy = { autoScalingReplacingUpdate: { willReplace: true }, autoScalingRollingUpdate: { maxBatchSize: 1 } };
});

// ---- zero-corpus keys: EnableVersionUpgrade, UseOnlineResharding (in place on Cloud Control), StartFleet
const domain = (s: cdk.Stack, enableVersionUpgrade?: boolean) => new opensearch.Domain(s, 'Domain', { version: opensearch.EngineVersion.OPENSEARCH_2_11, enableVersionUpgrade });
run('opensearch-version-upgrade', 'OK', s => { domain(s, true); }); // matches CloudFormation: no loss
run('opensearch-no-version-upgrade', 'OK', s => { domain(s); }); // a loss: CloudFormation would replace on an engine change
const rg = (s: cdk.Stack, online?: boolean) => {
  const r = new elasticache.CfnReplicationGroup(s, 'Rg', { replicationGroupDescription: 'x', cacheNodeType: 'cache.t3.micro', engine: 'redis', numNodeGroups: 2 });
  if (online !== undefined) { r.cfnOptions.updatePolicy = { useOnlineResharding: online }; }
};
run('elasticache-online-resharding', 'OK', s => { rg(s, true); });
run('elasticache-no-online-resharding', 'OK', s => { rg(s, false); });
run('appstream-start-fleet', 'ERROR', s => {
  new appstream.CfnFleet(s, 'Fleet', { instanceType: 'stream.standard.small', name: 'f', computeCapacity: { desiredInstances: 1 } }).addOverride('UpdatePolicy.StartFleet', true);
});

// ---- a policy key CloudFormation does not define for the type stays an error, opt-in or not
run('wrong-type-key', 'ERROR', s => { cfn(new s3.Bucket(s, 'B')).cfnOptions.updatePolicy = { autoScalingRollingUpdate: {} }; }, { [DROP]: true });
