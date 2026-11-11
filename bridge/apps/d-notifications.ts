/**
 * App D: S3 bucket notifications through aws-cdk's Custom::S3BucketNotifications handler (inline Python).
 * Owned bucket → SQS (prefix filter) and → Lambda (inline code); imported bucket (fromBucketName) → SQS.
 * Variant 'flag' sets @aws-cdk/aws-s3:keepNotificationInImportedBucket (owned bucket also Managed=false).
 * The imported bucket name comes from env BRIDGE3_IMPORTED_BUCKET (placeholder for plan; must exist for apply).
 */
import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3n from 'aws-cdk-lib/aws-s3-notifications';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as lambda from 'aws-cdk-lib/aws-lambda';

export function appContext(variant: string) {
  return variant === 'flag' ? { '@aws-cdk/aws-s3:keepNotificationInImportedBucket': true } : {};
}

export function build(app: cdk.App, _variant: string, _tf: boolean) {
  const stack = new cdk.Stack(app, 'NotifApp', { tags: { Project: 'bridge2' } });
  const owned = new s3.Bucket(stack, 'Owned', { removalPolicy: cdk.RemovalPolicy.DESTROY });
  const queue = new sqs.Queue(stack, 'Events');
  const fn = new lambda.Function(stack, 'OnRemoved', {
    runtime: lambda.Runtime.NODEJS_20_X,
    handler: 'index.handler',
    code: lambda.Code.fromInline('exports.handler = async (e) => { console.log(JSON.stringify(e)); };'),
  });
  owned.addEventNotification(s3.EventType.OBJECT_CREATED, new s3n.SqsDestination(queue), { prefix: 'in/' });
  owned.addEventNotification(s3.EventType.OBJECT_REMOVED, new s3n.LambdaDestination(fn));

  const imported = s3.Bucket.fromBucketName(stack, 'Shared', process.env.BRIDGE3_IMPORTED_BUCKET ?? 'bridge3-shared-notifications-placeholder');
  imported.addEventNotification(s3.EventType.OBJECT_CREATED, new s3n.SqsDestination(queue), { suffix: '.json' });

  new cdk.CfnOutput(stack, 'QueueUrl', { value: queue.queueUrl });
  new cdk.CfnOutput(stack, 'OwnedBucket', { value: owned.bucketName });
  return stack;
}
