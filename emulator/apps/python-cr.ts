/**
 * A Python-handler custom resource through cfncompat_custom_resource: a Lambda (python3.13, file asset published by
 * cdk-assets) with an imported, pre-created role, a CustomResource whose ServiceToken is the function, and an SSM
 * parameter fed by the handler's response Data. Responses go to an existing bucket (the bridge's
 * `customResourceResponseBucket` option) instead of the bridge-owned unnamed bucket the emulator cannot create.
 * Usage: tsx python-cr.ts <outdir> [v1|v2]   (v2 changes a resource property: an Update request)
 */
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { CdktnSynthesisBackend } from '@cdktn/awscdk-backend';

const [outdir, value = 'v1'] = process.argv.slice(2);
const app = new cdk.App({
  outdir,
  synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1', customResourceResponseBucket: 't1-cfncompat-responses', retainPolicy: (process.env.BRIDGE_RETAIN_POLICY || undefined) as any }),
  context: { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' } },
});
const stack = new cdk.Stack(app, 'PyCr');
const role = iam.Role.fromRoleArn(stack, 'Role', 'arn:aws:iam::000000000000:role/t1-pycr-handler', { mutable: false });
const fn = new lambda.Function(stack, 'Handler', {
  runtime: lambda.Runtime.PYTHON_3_13,
  handler: 'index.handler',
  code: lambda.Code.fromAsset(path.join(__dirname, 'python-cr-handler')),
  role,
  timeout: cdk.Duration.seconds(30),
});
const cr = new cdk.CustomResource(stack, 'Echo', { serviceToken: fn.functionArn, resourceType: 'Custom::T1Echo', properties: { Value: value } });
new ssm.StringParameter(stack, 'Out', { parameterName: '/t1/pycr/echo', stringValue: cr.getAttString('Echo') });
app.synth();
