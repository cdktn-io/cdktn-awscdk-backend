/**
 * App G: a generic, synthetic shape of a workload whose nested stacks exist only for CloudFormation's 500-resource
 * limit. Six conditions sit in two nested stacks, each on a nested String parameter that the root feeds from one
 * root String parameter with a default (`DeploymentStage`):
 *   A  Equals(stage, "prod")       Fn::If in an SSM parameter value, literal / parameter
 *   B  Not(Equals(stage, "prod"))  gates an IAM role
 *   C  Not(Equals(stage, "prod"))  gates an IAM managed policy
 *   D  Not(Equals(stage, "prod"))  Fn::If in a Lambda property, literal / literal
 *   E  Not(Equals(stage, "prod"))  gates an SNS topic
 *   F  Not(Equals(stage, "prod"))  Fn::If in a custom-resource property, list of 2 objects / list of 2 objects
 * Values also flow both ways: the root's bucket name goes down, a nested function ARN comes back up to the root.
 * Variants: `unpinned` (no context: B, C and E are deploy-time: a synth error by design), `ifs-only` (unpinned, B, C
 * and E gate nothing), `prod` and `dev` (the root parameter pinned with @cdktn/bridge:parameterValues: all six decided).
 */
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { Fn, CfnCondition, CfnParameter, CfnOutput, CustomResource, NestedStack } from 'aws-cdk-lib';
import type { Construct } from 'constructs';

export function appContext(variant: string): Record<string, any> {
  return variant === 'prod' || variant === 'dev' ? { '@cdktn/bridge:parameterValues': { DeploymentStage: variant } } : {};
}

const trust = { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: 'lambda.amazonaws.com' } }] };

/** a nested stack with a `Stage` parameter and the two condition shapes on it */
class Segment extends NestedStack {
  public readonly stage: string;
  constructor(scope: Construct, id: string, stage: string) {
    super(scope, id, { parameters: { Stage: stage } });
    this.stage = new CfnParameter(this, 'Stage', { type: 'String' }).valueAsString;
  }
  public isProd(id: string) { return new CfnCondition(this, id, { expression: Fn.conditionEquals(this.stage, 'prod') }); }
  public notProd(id: string) { return new CfnCondition(this, id, { expression: Fn.conditionNot(Fn.conditionEquals(this.stage, 'prod')) }); }
}

export function build(app: cdk.App, variant: string, _tf: boolean) {
  // variant `ifs-only`: B, C and E are defined but gate nothing, to show how A, D and F render when unpinned
  const gate = (r: cdk.CfnResource, c: CfnCondition) => { if (variant !== 'ifs-only') { r.cfnOptions.condition = c; } };
  const root = new cdk.Stack(app, 'SegmentedApp');
  const stage = new CfnParameter(root, 'DeploymentStage', { type: 'String', default: 'dev' });
  const artifacts = new s3.CfnBucket(root, 'Artifacts');

  // nested stack 1: configuration and access
  const config = new Segment(root, 'Config', stage.valueAsString);
  const endpointCond = config.isProd('ProdEndpoint'); // A
  new ssm.CfnParameter(config, 'Endpoint', { type: 'String', value: Fn.conditionIf(endpointCond.logicalId, 'https://api.example.com', config.stage).toString() });
  const roleCond = config.notProd('RoleOutsideProd'); // B
  const role = new iam.CfnRole(config, 'DebugRole', { assumeRolePolicyDocument: trust });
  gate(role, roleCond);
  const policyCond = config.notProd('PolicyOutsideProd'); // C
  const policy = new iam.CfnManagedPolicy(config, 'DebugPolicy', {
    policyDocument: { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: 's3:GetObject', Resource: Fn.join('', [artifacts.attrArn, '/*']) }] },
  });
  gate(policy, policyCond);

  // nested stack 2: compute
  const compute = new Segment(root, 'Compute', stage.valueAsString);
  const memCond = compute.notProd('SmallOutsideProd'); // D
  const fnRole = new iam.CfnRole(compute, 'WorkerRole', { assumeRolePolicyDocument: trust });
  const worker = new lambda.CfnFunction(compute, 'Worker', {
    role: fnRole.attrArn, runtime: 'nodejs22.x', handler: 'index.handler', code: { zipFile: 'exports.handler = async () => ({})' },
    memorySize: Fn.conditionIf(memCond.logicalId, 128, 1024) as any,
    environment: { variables: { ARTIFACTS: artifacts.ref } }, // down: the root's bucket name
  });
  const topicCond = compute.notProd('AlertsOutsideProd'); // E
  const topic = new sns.CfnTopic(compute, 'DebugAlerts');
  gate(topic, topicCond);
  const seedCond = compute.notProd('SeedOutsideProd'); // F
  new CustomResource(compute, 'Seed', {
    serviceToken: worker.attrArn,
    properties: { Items: Fn.conditionIf(seedCond.logicalId, [{ name: 'a', size: 1 }, { name: 'b', size: 2 }], [{ name: 'x', size: 10 }, { name: 'y', size: 20 }]) },
  });

  new CfnOutput(root, 'WorkerArn', { value: worker.attrArn }); // up: a nested attribute read by the root
  return root;
}
