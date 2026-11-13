/**
 * UpdatePolicy / CreationPolicy probes (policies.ts). Usage: tsx probes-updatepolicy.ts <src|copy-of-src> <outdir>
 * Each case builds a tiny app, synthesizes it and prints the expected outcome, then OK/ERROR plus what it checks: the
 * lifecycle of the Auto Scaling group and its dependents, the terraform_data replacement trigger, and the policy losses
 * of the bridge report. A line ending in `!! UNEXPECTED` differs from the stated expectation.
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
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);
fs.mkdirSync(outRoot, { recursive: true });

const DROP = '@cdktn/bridge:dropUnsupportedPolicies';
const POLICY_LOSS = /UpdatePolicy|CreationPolicy|WaitCondition|dropped \(context/;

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
  return { lifecycles, triggers, losses: report.losses.filter((l: string) => POLICY_LOSS.test(l)) };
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
run('replacing-named-asg', 'ERROR', s => { asgOf(s, { autoScalingGroupName: 'my-group', updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() }); });
run('replacing-named-capacity-provider', 'ERROR', s => {
  const vpc = vpcOf(s);
  const asg = asgOf(s, { machineImage: ecs.EcsOptimizedImage.amazonLinux2(), updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() }, vpc);
  new ecs.Cluster(s, 'Cluster', { vpc }).addAsgCapacityProvider(new ecs.AsgCapacityProvider(s, 'Cp', { autoScalingGroup: asg, capacityProviderName: 'my-cp' }));
});
run('replacing-will-replace-false', 'OK', s => { cfn(asgOf(s)).cfnOptions.updatePolicy = { autoScalingReplacingUpdate: { willReplace: false } }; });

// ---- (ASG, AutoScalingRollingUpdate) and (ASG, AutoScalingInstanceRefresh): need cfncompat_autoscaling_update_policy
run('rolling', 'ERROR', s => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() }); });
run('rolling-drop', 'OK', s => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.rollingUpdate() }); }, { [DROP]: true });
run('instance-refresh', 'ERROR', s => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.instanceRefresh({ strategy: autoscaling.InstanceRefreshStrategy.ROLLING }) }); });
run('instance-refresh-drop', 'OK', s => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.instanceRefresh({ strategy: autoscaling.InstanceRefreshStrategy.ROLLING }) }); }, { [DROP]: true });

// ---- (Lambda::Alias, CodeDeployLambdaAliasUpdate)
const aliasApp = (s: cdk.Stack) => {
  const fn = new lambda.Function(s, 'Fn', { runtime: lambda.Runtime.NODEJS_20_X, handler: 'index.handler', code: lambda.Code.fromInline('exports.handler = async () => 1;') });
  const alias = new lambda.Alias(s, 'Live', { aliasName: 'live', version: fn.currentVersion });
  new codedeploy.LambdaDeploymentGroup(s, 'Dg', { alias, deploymentConfig: codedeploy.LambdaDeploymentConfig.ALL_AT_ONCE });
};
run('codedeploy-alias', 'ERROR', aliasApp);
run('codedeploy-alias-drop', 'OK', aliasApp, { [DROP]: true });

// ---- (EC2::Instance, ResourceSignal) and (ASG, ResourceSignal): need cfncompat_wait_condition(_handle)
const instanceApp = (s: cdk.Stack) => {
  new ec2.Instance(s, 'Web', { vpc: vpcOf(s), instanceType: new ec2.InstanceType('t3.micro'), machineImage: ec2.MachineImage.latestAmazonLinux2023(), resourceSignalTimeout: cdk.Duration.minutes(5) });
};
run('instance-signal', 'ERROR', instanceApp);
run('instance-signal-drop', 'OK', instanceApp, { [DROP]: true });
run('asg-signal', 'ERROR', s => { asgOf(s, { signals: autoscaling.Signals.waitForAll({ timeout: cdk.Duration.minutes(5) }) }); });
run('asg-signal-drop', 'OK', s => { asgOf(s, { signals: autoscaling.Signals.waitForAll({ timeout: cdk.Duration.minutes(5) }) }); }, { [DROP]: true });

// ---- WaitCondition types (L1 only)
const waitApp = (s: cdk.Stack) => {
  const h = new cdk.CfnWaitConditionHandle(s, 'Handle');
  new cdk.CfnWaitCondition(s, 'Wait', { handle: h.ref, timeout: '300', count: 1 });
};
run('wait-condition', 'ERROR', waitApp);
run('wait-condition-drop', 'OK', waitApp, { [DROP]: true }); // both dropped: the only Ref to the handle is in the dropped WaitCondition
run('wait-handle-drop-referenced', 'ERROR', s => { // the handle is dropped, an output's Ref to it is not
  new cdk.CfnOutput(s, 'Url', { value: new cdk.CfnWaitConditionHandle(s, 'Handle').ref });
}, { [DROP]: true });
run('wait-handle-drop-unreferenced', 'OK', s => { new cdk.CfnWaitConditionHandle(s, 'Handle'); new s3.Bucket(s, 'B'); }, { [DROP]: true });

// ---- mixed: a supported and an unsupported policy on one resource
const mixed = (s: cdk.Stack) => { asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.replacingUpdate(), signals: autoscaling.Signals.waitForMinCapacity({ timeout: cdk.Duration.minutes(5) }) }); };
run('mixed-replacing-signal', 'ERROR', mixed);
run('mixed-replacing-signal-drop', 'OK', mixed, { [DROP]: true }); // the signal wait is dropped, the replacement still mapped
run('mixed-rolling-replacing', 'ERROR', s => {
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
