/**
 * Cross-stack pair (the evaluation's xs app): Producer has an SQS queue; Consumer an SNS topic named from the
 * queue and an SSM parameter holding the queue ARN. S3 state in the emulator through the bridge's own `backend`
 * option, so the derived terraform_remote_state carries the endpoint too.
 * Usage: EMU=https://127.0.0.1:PORT tsx crossstack.ts <outdir> [v1|v2]   (v2 renames the producer's queue)
 */
import * as cdk from 'aws-cdk-lib';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { S3Backend } from 'cdktn';
import { CdktnSynthesisBackend } from '@cdktn/awscdk-backend';

const [outdir, suffix = 'v1'] = process.argv.slice(2);
const EMU = process.env.EMU!;
const app = new cdk.App({
  outdir,
  synthesisBackendBeta1: new CdktnSynthesisBackend({
    region: 'us-east-1',
    retainPolicy: (process.env.BRIDGE_RETAIN_POLICY || undefined) as any,
    backend: (tf: any, stack: cdk.Stack) => new S3Backend(tf, {
      bucket: 'tfstate', key: `xs/${stack.stackName}.tfstate`, region: 'us-east-1',
      usePathStyle: true, useLockfile: true, endpoints: { s3: EMU, sts: EMU },
    } as any),
  }),
  context: { targetVersions: { terraform: '>=1.10.0', opentofu: '>=1.10.0' } },
});
const p = new cdk.Stack(app, 'Producer');
const q = new sqs.Queue(p, 'Q', { queueName: `xs-q-${suffix}` });
const c = new cdk.Stack(app, 'Consumer');
new sns.Topic(c, 'T', { topicName: cdk.Fn.join('-', [q.queueName, 'topic']) });
new ssm.StringParameter(c, 'P', { parameterName: '/xs/queue-arn', stringValue: q.queueArn });
app.synth();
