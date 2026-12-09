/**
 * App B: s3.Bucket + ec2.Instance in a Vpc; bucket.grantRead(instance) flows into the instance role's
 * DefaultPolicy. The machine image is AL2023 through the SSM-parameter-backed CfnParameter that aws-cdk
 * generates (AWS::SSM::Parameter::Value<AWS::EC2::Image::Id>).
 * Interop: bucket ARN → native terraform_data + output (aws-cdk → cdktn); a terraform_data value →
 * the instance's Name tag via toCdk (cdktn → aws-cdk).
 */
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { DataResource, TerraformOutput } from 'cdktn';
import { terraformStackFor, toCdk, resourceFor } from '@cdktn/awscdk-backend';
import type { CcBucket } from '@cdktn/awscc/aws-s3';

export function build(app: cdk.App, _variant: string, tf: boolean) {
  const stack = new cdk.Stack(app, 'GrantApp', { tags: { Project: 'bridge2' } });
  const vpc = new ec2.Vpc(stack, 'Vpc', {
    maxAzs: 2,
    natGateways: 1,
    restrictDefaultSecurityGroup: false,
    subnetConfiguration: [
      { name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
      { name: 'private', subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 24 },
    ],
  });
  const bucket = new s3.Bucket(stack, 'Data', { enforceSSL: false });
  const instance = new ec2.Instance(stack, 'Instance', {
    vpc,
    instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.NANO),
    machineImage: ec2.MachineImage.latestAmazonLinux2023(),
    detailedMonitoring: true,
  });
  instance.addUserData('dnf install -y awscli', `aws s3 ls s3://${bucket.bucketName}/`);
  bucket.grantRead(instance);
  instance.addToRolePolicy(new cdk.aws_iam.PolicyStatement({ actions: ['ssm:GetParameter'], resources: ['*'] }));

  new cdk.CfnOutput(stack, 'BucketName', { value: bucket.bucketName });
  new cdk.CfnOutput(stack, 'InstanceId', { value: instance.instanceId });

  if (tf) {
    const ts = terraformStackFor(stack);
    const seed = new DataResource(ts, 'Seed', { input: { owner: 'bridge2-tf-seed' } });
    cdk.Tags.of(instance).add('Seed', toCdk.string(seed.getStringAttribute('output.owner')));
    new DataResource(ts, 'BucketFacts', { input: { arn: bucket.bucketArn, objects: bucket.arnForObjects('*') } });
    new TerraformOutput(ts, 'RoleArn', { value: instance.role.roleArn });
    // the typed Cc handle of an L1, before synth: its attributes are plain cdktn references
    const ccBucket = resourceFor<CcBucket>(bucket.node.defaultChild as cdk.CfnResource) as CcBucket;
    new TerraformOutput(ts, 'BucketRegionalDomain', { value: ccBucket.regionalDomainName });
  }
  return stack;
}
