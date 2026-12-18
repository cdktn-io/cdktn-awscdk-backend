/**
 * One stack with a Lambda from a file asset, for `cdk deploy` through the CLI fork, which publishes the asset to the
 * bootstrap bucket before the engine applies. Variant `image` adds a Docker image asset (ECR) with no consumer.
 * Usage: tsx lambda-asset.ts <outdir> [file|image]
 */
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as ecrAssets from 'aws-cdk-lib/aws-ecr-assets';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { CdktnSynthesisBackend } from '@cdktn/awscdk-backend';

const [outdir, variant = 'file'] = process.argv.slice(2);
const app = new cdk.App({
  outdir,
  synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1', retainPolicy: (process.env.BRIDGE_RETAIN_POLICY || undefined) as any }),
  context: { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.8.0' } },
});
const stack = new cdk.Stack(app, 'LambdaAsset');
const fn = new lambda.Function(stack, 'Fn', {
  runtime: lambda.Runtime.PYTHON_3_13,
  handler: 'index.handler',
  code: lambda.Code.fromAsset(path.join(__dirname, 'lambda-asset-handler')),
});
new cdk.CfnOutput(stack, 'FunctionName', { value: fn.functionName });
if (variant === 'image') {
  const image = new ecrAssets.DockerImageAsset(stack, 'Image', { directory: path.join(__dirname, 'image-asset') });
  new cdk.CfnOutput(stack, 'ImageUri', { value: image.imageUri });
}
app.synth();
