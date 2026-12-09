/**
 * App A: ec2.Vpc with public + private subnets across AZs (CIDR subnetting and subnetType logic).
 * variant 'agnostic': env-agnostic stack (Fn::GetAZs, 2 AZs); 'concrete': us-east-1 with a placeholder
 * account and the AZ context lookup pre-filled (what the CDK CLI would write into cdk.context.json).
 * Interop demos: a native terraform_data feeds the Vpc's Name (cdktn → aws-cdk, toCdk), and the Vpc id
 * and subnet ids feed a native terraform_data and outputs (aws-cdk → cdktn, foreign-token hook).
 */
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { DataResource, TerraformOutput } from 'cdktn';
import { terraformStackFor, toCdk } from '@cdktn/awscdk-backend';

export const PLACEHOLDER_ACCOUNT = '000000000000';
export function appContext(variant: string): Record<string, any> {
  return variant === 'concrete'
    ? { [`availability-zones:account=${PLACEHOLDER_ACCOUNT}:region=us-east-1`]: ['us-east-1a', 'us-east-1b', 'us-east-1c', 'us-east-1d'] }
    : {};
}

export function build(app: cdk.App, variant: string, tf: boolean) {
  const env = variant.startsWith('concrete') ? { account: PLACEHOLDER_ACCOUNT, region: 'us-east-1' } : undefined;
  const stack = new cdk.Stack(app, 'VpcApp', { env, tags: { Project: 'bridge2', Owner: 'seam-spike' } });

  let vpcName: string = 'bridge2-vpc';
  let name: DataResource | undefined;
  if (tf) {
    name = new DataResource(terraformStackFor(stack), 'NameSeed', { input: { name: 'bridge2-vpc-from-tf' } });
    vpcName = toCdk.string(name.getStringAttribute('output.name'));
  }

  const vpc = new ec2.Vpc(stack, 'Vpc', {
    vpcName,
    ipAddresses: ec2.IpAddresses.cidr('10.0.0.0/16'),
    maxAzs: variant.startsWith('concrete') ? 3 : 2,
    natGateways: 1,
    restrictDefaultSecurityGroup: false,
    subnetConfiguration: [
      { name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
      { name: 'private', subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 22 },
      { name: 'isolated', subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 28 },
    ],
  });

  new cdk.CfnOutput(stack, 'VpcId', { value: vpc.vpcId });
  new cdk.CfnOutput(stack, 'PublicSubnetIds', { value: cdk.Fn.join(',', vpc.publicSubnets.map(s => s.subnetId)) });
  new cdk.CfnOutput(stack, 'PrivateAzs', { value: cdk.Fn.join(',', vpc.privateSubnets.map(s => s.availabilityZone)) });

  if (tf) {
    const ts = terraformStackFor(stack);
    // aws-cdk tokens (L2 attributes) inside native cdktn values
    new DataResource(ts, 'VpcFacts', { input: { vpc: vpc.vpcId, cidr: vpc.vpcCidrBlock, isolated: vpc.isolatedSubnets[0].subnetId } });
    new TerraformOutput(ts, 'FirstPrivateSubnetCidr', { value: vpc.privateSubnets[0].ipv4CidrBlock });
  }
  return stack;
}
