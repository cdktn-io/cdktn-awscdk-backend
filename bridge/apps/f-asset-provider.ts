/**
 * App F: lambda.Function with Code.fromAsset of a local directory, used as the onEvent handler of a
 * cr.Provider (provider framework, whose own handler is a file asset too), behind a CustomResource whose
 * response Data is read back with getAttString.
 */
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as cr from 'aws-cdk-lib/custom-resources';

export function build(app: cdk.App, _variant: string, _tf: boolean) {
  const stack = new cdk.Stack(app, 'ProviderApp', { tags: { Project: 'bridge2' } });
  const onEvent = new lambda.Function(stack, 'OnEvent', {
    runtime: lambda.Runtime.NODEJS_20_X,
    handler: 'index.handler',
    code: lambda.Code.fromAsset(path.join(__dirname, 'f-handler')),
    timeout: cdk.Duration.seconds(30),
  });
  const provider = new cr.Provider(stack, 'Provider', { onEventHandler: onEvent });
  const res = new cdk.CustomResource(stack, 'Greeting', {
    serviceToken: provider.serviceToken,
    resourceType: 'Custom::Greeting',
    properties: { Greeting: 'hello', Name: 'bridge3', Count: 3 },
    serviceTimeout: cdk.Duration.minutes(5),
  });
  new cdk.CfnOutput(stack, 'Message', { value: res.getAttString('Message') });
  new cdk.CfnOutput(stack, 'PhysicalId', { value: res.ref });
  return stack;
}
