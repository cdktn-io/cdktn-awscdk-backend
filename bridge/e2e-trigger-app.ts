/**
 * The app of e2e-replace-identity.sh. Usage: tsx e2e-trigger-app.ts <src|copy-of-src> <outdir> <user-data-text>
 * An ECS capacity on a ReplacingUpdate group with a launch template (feature flag): capacity provider, cluster
 * association, an EC2 service on the provider, step scaling (policies + alarms), a warm pool and the drain hook. The
 * user data holds a literal (the "real change" knob: re-synthesized with another text), a custom resource's output
 * (unknown at plan whenever the custom resource updates, then resolving to the same value) and the security group.
 */
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as cw from 'aws-cdk-lib/aws-cloudwatch';
const [srcDir, outdir, text] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);

const app = new cdk.App({
  outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1' }),
  context: { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' }, '@aws-cdk/aws-autoscaling:generateLaunchTemplateInsteadOfLaunchConfig': true },
});
const s = new cdk.Stack(app, 'S');
const vpc = new ec2.Vpc(s, 'Vpc', { maxAzs: 2, natGateways: 0, subnetConfiguration: [{ name: 'pub', subnetType: ec2.SubnetType.PUBLIC }] });
const asg = new autoscaling.AutoScalingGroup(s, 'Asg', {
  vpc, instanceType: new ec2.InstanceType('t3.micro'), machineImage: ecs.EcsOptimizedImage.amazonLinux2(), updatePolicy: autoscaling.UpdatePolicy.replacingUpdate(),
});
const seed = new cdk.CustomResource(s, 'Seed', { serviceToken: 'arn:aws:lambda:us-east-1:111111111111:function:seed', properties: { Gen: '1' } });
asg.addUserData(`echo ${text}`, `echo seed=${seed.getAttString('Value')}`);
const cluster = new ecs.Cluster(s, 'C', { vpc });
const cp = new ecs.AsgCapacityProvider(s, 'Cp', { autoScalingGroup: asg, enableManagedTerminationProtection: false });
cluster.addAsgCapacityProvider(cp);
const td = new ecs.Ec2TaskDefinition(s, 'Td');
td.addContainer('c', { image: ecs.ContainerImage.fromRegistry('nginx'), memoryLimitMiB: 128 });
new ecs.Ec2Service(s, 'Svc', { cluster, taskDefinition: td, capacityProviderStrategies: [{ capacityProvider: cp.capacityProviderName, weight: 1 }] });
asg.scaleOnMetric('Step', { metric: new cw.Metric({ namespace: 'X', metricName: 'Y' }), scalingSteps: [{ upper: 10, change: -1 }, { lower: 50, change: +1 }] });
asg.addWarmPool({ minSize: 0 });
app.synth();
