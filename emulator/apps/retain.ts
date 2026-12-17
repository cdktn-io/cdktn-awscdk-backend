/**
 * The bridge's default retainPolicy ('forget'): a DynamoDB table (aws-cdk retains tables by default) next to an SQS
 * queue (deleted by default). The backend is built without retainPolicy, so the run.js default 'record' does not apply.
 * Usage: tsx retain.ts <outdir> [v1|v2]   (v2 renames the table: a replacement, which forgets the old one)
 */
import * as cdk from 'aws-cdk-lib';
import * as ddb from 'aws-cdk-lib/aws-dynamodb';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { CdktnSynthesisBackend } from '@cdktn/awscdk-backend';

const [outdir, suffix = 'v1'] = process.argv.slice(2);
const app = new cdk.App({
  outdir,
  synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1' }),
  context: { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' } },
});
const s = new cdk.Stack(app, 'Retain');
new ddb.Table(s, 'Kept', { tableName: `t1-retain-${suffix}`, partitionKey: { name: 'pk', type: ddb.AttributeType.STRING } });
new sqs.Queue(s, 'Deleted', { queueName: 't1-retain-deleted' });
app.synth();
