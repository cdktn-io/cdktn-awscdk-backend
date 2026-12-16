/**
 * The guard's negative case: an IAM role nothing reads, so awscc applies it "successfully" as an empty Cloud Control
 * record while no role exists in IAM. The tier must fail this run at the guard.
 * With `cdktn` (the patch image, where IAM roles are real) the hollow resource is a Logs QueryDefinition, a type
 * neither Cloud Control nor CloudFormation's provisioner implements there.
 * Usage: tsx blob-role.ts <outdir> [cdktn]
 */
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { CdktnSynthesisBackend } from '@cdktn/awscdk-backend';

const [outdir, flavour] = process.argv.slice(2);
const app = new cdk.App({
  outdir,
  synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1', retainPolicy: (process.env.BRIDGE_RETAIN_POLICY || undefined) as any }),
  context: { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' } },
});
const s = new cdk.Stack(app, 'BlobRole');
new sqs.Queue(s, 'Real');
if (flavour === 'cdktn') new logs.CfnQueryDefinition(s, 'Hollow', { name: 't1-hollow', queryString: 'fields @message' });
else new iam.Role(s, 'Hollow', { assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com') });
app.synth();
