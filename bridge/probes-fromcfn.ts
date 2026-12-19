/** fromCfn switch probes. Usage: tsx probes-fromcfn.ts <src|copy-of-src> <outdir> — same cases on either bridge. */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as efs from 'aws-cdk-lib/aws-efs';
import * as glue from 'aws-cdk-lib/aws-glue';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as ssm from 'aws-cdk-lib/aws-ssm';
const [srcDir, outRoot] = process.argv.slice(2);
const { CdktnSynthesisBackend, reportFor } = require(`./${srcDir}`);

function run(name: string, f: (s: cdk.Stack) => void, show: (tf: any, s: cdk.Stack) => any) {
  const outdir = path.join(outRoot, name);
  fs.rmSync(outdir, { recursive: true, force: true });
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1' }), context: { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' } } });
  const s = new cdk.Stack(app, 'P');
  try {
    f(s); app.synth();
    console.log(name, 'OK', JSON.stringify(show(JSON.parse(fs.readFileSync(`${outdir}/terraform/stacks/P/cdk.tf.json`, 'utf8')), s)));
  } catch (e: any) { console.log(name, 'ERROR', String(e.message).split('\n')[0].slice(0, 260)); }
}
const cfn = (c: any) => c.node.defaultChild as cdk.CfnResource;
const queues = (tf: any) => Object.values<any>(tf.resource.awscc_sqs_queue).map(q => q.queue_name).filter(Boolean);
const bucket = (tf: any) => Object.values<any>(tf.resource.awscc_s3_bucket)[0];
// a key that exists in the resource, but at another nesting level (the flat map accepted it)
run('other-level-key', s => { cfn(new s3.Bucket(s, 'B', { lifecycleRules: [{ expiration: cdk.Duration.days(1) }] })).addPropertyOverride('LifecycleConfiguration.Rules.0.BucketName', 'x'); }, bucket);
// an unknown key deep inside a struct list
run('nested-unknown', s => { cfn(new s3.Bucket(s, 'B', { lifecycleRules: [{ expiration: cdk.Duration.days(1) }] })).addPropertyOverride('LifecycleConfiguration.Rules.0.Bogus', 'x'); }, bucket);
// a literal "$" right before a token: in a template "a$${x}" is the $${ escape and the token becomes text
run('dollar-before-token', s => { const d = new sqs.Queue(s, 'D'); new sqs.Queue(s, 'Q', { queueName: `a$${d.queueName}` }); }, queues);
// a literal "${" before a token in the same string
run('interp-before-token', s => { const d = new sqs.Queue(s, 'D'); new sqs.Queue(s, 'Q', { queueName: '${x}-' + d.queueName }); }, queues);
// stack tags on a map (SSM) and a list (SQS) Tags; resource tags win
run('stack-tags', s => {
  s.tags.setTag('Project', 'p'); s.tags.setTag('Team', 'stack'); // stack-level only, no aspect (like Stack props.tags)
  const p = new ssm.StringParameter(s, 'Par', { stringValue: 'v' }); cdk.Tags.of(p).add('Team', 'res');
  const q = new sqs.Queue(s, 'Q'); cdk.Tags.of(q).add('Team', 'res');
}, tf => [Object.values<any>(tf.resource.awscc_ssm_parameter)[0].tags, Object.values<any>(tf.resource.awscc_sqs_queue)[0].tags]);
// stack tags are rendered by each L1's own tag manager (property and format per type), below the resource's own tags
const stackTags = (s: cdk.Stack) => { s.tags.setTag('Project', 'p'); s.tags.setTag('Team', 'stack'); };
const attr = (tf: any, type: string, a: string) => Object.fromEntries(Object.entries<any>(tf.resource[type] ?? {}).map(([k, r]) => [k, r[a] ?? null]));
// Auto Scaling group (TagType.AUTOSCALING_GROUP): stack tags propagate at launch; an own tag keeps its own flag
run('stack-tags-asg', s => {
  stackTags(s);
  const asg = (id: string, tags?: autoscaling.CfnAutoScalingGroup.TagPropertyProperty[]) => new autoscaling.CfnAutoScalingGroup(s, id, { minSize: '0', maxSize: '1', availabilityZones: ['us-east-1a'], tags });
  asg('Plain');
  cdk.Tags.of(asg('Own')).add('Team', 'res');
  cdk.Tags.of(asg('NoLaunch')).add('Team', 'res', { applyToLaunchedInstances: false });
  asg('Prop', [{ key: 'Owner', value: 'o', propagateAtLaunch: false }]);
}, (tf, s) => [attr(tf, 'awscc_autoscaling_auto_scaling_group', 'tags'), reportFor(s).losses]);
// tag properties not named Tags: a map (UserPoolTags) and lists (HostedZoneTags, FileSystemTags)
run('stack-tags-named-props', s => {
  stackTags(s);
  new cognito.CfnUserPool(s, 'Pool', { userPoolTags: { Team: 'res' } });
  new route53.CfnHostedZone(s, 'Zone', { name: 'example.com', hostedZoneTags: [{ key: 'Team', value: 'res' }] });
  new efs.CfnFileSystem(s, 'Fs');
}, (tf, s) => [attr(tf, 'awscc_cognito_user_pool', 'user_pool_tags'), attr(tf, 'awscc_route53_hosted_zone', 'hosted_zone_tags'), attr(tf, 'awscc_efs_file_system', 'file_system_tags'), reportFor(s).losses]);
// free-form JSON Tags of a taggable L1 (ApiGatewayV2 stage, TagType.MAP); a JSON-text override replaces them (a loss);
// an untaggable L1 (Glue::CustomEntityType, no tag manager) gets none, as in CloudFormation (no loss)
run('stack-tags-json', s => {
  stackTags(s);
  const api = new apigwv2.HttpApi(s, 'Api'); // $default stage without resource tags
  new apigwv2.CfnStage(s, 'Tagged', { apiId: api.apiId, stageName: 'v1', tags: { Team: 'res' } });
  new apigwv2.CfnStage(s, 'Text', { apiId: api.apiId, stageName: 'v2' }).addPropertyOverride('Tags', '{"Team":"res"}');
  new glue.CfnCustomEntityType(s, 'Cet', { name: 'c', regexString: 'x' });
}, (tf, s) => [Object.values<any>(tf.resource.awscc_apigatewayv2_stage).map(r => r.tags), Object.values<any>(tf.resource.awscc_glue_custom_entity_type)[0].tags ?? null, reportFor(s).losses]);
// a tag removed on the resource stays removed (CloudFormation would still copy the stack tag); a list override is a loss
run('stack-tags-removed-overridden', s => {
  stackTags(s);
  cdk.Tags.of(new sqs.Queue(s, 'Removed')).remove('Team');
  cfn(new sqs.Queue(s, 'Overridden')).addPropertyOverride('Tags', [{ Key: 'Own', Value: 'o' }]);
}, (tf, s) => [attr(tf, 'awscc_sqs_queue', 'tags'), reportFor(s).losses]);
// a raw CfnResource has no tag manager: the bridge builds one over the tag property its awscc binding names, so
// aws-cdk still merges and formats (list, Auto Scaling group, map); a reference value passes through; none on a type
// without a tag property (IAM managed policy)
run('stack-tags-raw', s => {
  stackTags(s);
  const d = new sqs.CfnQueue(s, 'D');
  new cdk.CfnResource(s, 'Raw', { type: 'AWS::SQS::Queue', properties: { DelaySeconds: 1, Tags: [{ Key: 'Team', Value: 'res' }, { Key: 'Ref', Value: d.attrQueueName }] } });
  new cdk.CfnResource(s, 'RawAsg', { type: 'AWS::AutoScaling::AutoScalingGroup', properties: { MinSize: '0', MaxSize: '1', AvailabilityZones: ['us-east-1a'], Tags: [{ Key: 'Team', Value: 'res', PropagateAtLaunch: false }] } });
  new cdk.CfnResource(s, 'RawMap', { type: 'AWS::SSM::Parameter', properties: { Type: 'String', Value: 'v', Tags: { Team: 'res' } } });
  new cdk.CfnResource(s, 'RawPolicy', { type: 'AWS::IAM::ManagedPolicy', properties: { PolicyDocument: { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: 's3:GetObject', Resource: '*' }] } } });
}, (tf, s) => [attr(tf, 'awscc_sqs_queue', 'tags'), attr(tf, 'awscc_autoscaling_auto_scaling_group', 'tags'), attr(tf, 'awscc_ssm_parameter', 'tags'), reportFor(s).losses]);
// a raw resource's tags as one deploy-time Fn::If: the same bridge error as on an L1
run('stack-tags-raw-token', s => {
  stackTags(s);
  const c = new cdk.CfnCondition(s, 'C', { expression: cdk.Fn.conditionEquals(new cdk.CfnParameter(s, 'Env').valueAsString, 'prod') });
  new cdk.CfnResource(s, 'Raw', { type: 'AWS::SQS::Queue', properties: { Tags: cdk.Fn.conditionIf(c.logicalId, [{ Key: 'Env', Value: 'prod' }], cdk.Aws.NO_VALUE) } });
}, tf => attr(tf, 'awscc_sqs_queue', 'tags'));
// tags as one deploy-time Fn::If: aws-cdk cannot add literal tags to it (a bridge error naming the resource)
run('stack-tags-token-whole', s => {
  stackTags(s);
  const c = new cdk.CfnCondition(s, 'C', { expression: cdk.Fn.conditionEquals(new cdk.CfnParameter(s, 'Env').valueAsString, 'prod') });
  new sqs.CfnQueue(s, 'Q', { tags: cdk.Fn.conditionIf(c.logicalId, [{ Key: 'Env', Value: 'prod' }], cdk.Aws.NO_VALUE) as any });
}, tf => attr(tf, 'awscc_sqs_queue', 'tags'));
// a list of literal tags plus one deploy-time Fn::If item: the tag manager keeps the item after the literal tags
run('stack-tags-token-item', s => {
  stackTags(s);
  const c = new cdk.CfnCondition(s, 'C', { expression: cdk.Fn.conditionEquals(new cdk.CfnParameter(s, 'Env').valueAsString, 'prod') });
  new sqs.CfnQueue(s, 'Q', { tags: [{ key: 'Own', value: 'o' }, cdk.Fn.conditionIf(c.logicalId, { Key: 'Env', Value: 'prod' }, cdk.Aws.NO_VALUE) as any] });
}, tf => attr(tf, 'awscc_sqs_queue', 'tags'));
// a deploy-time item that can carry a stack tag's key would put that key in the list twice: a bridge error
run('stack-tags-token-item-clash', s => {
  stackTags(s);
  const c = new cdk.CfnCondition(s, 'C', { expression: cdk.Fn.conditionEquals(new cdk.CfnParameter(s, 'Env').valueAsString, 'prod') });
  new sqs.CfnQueue(s, 'Q', { tags: [{ key: 'Own', value: 'o' }, cdk.Fn.conditionIf(c.logicalId, { Key: 'Team', Value: 'prod' }, cdk.Aws.NO_VALUE) as any] });
}, tf => attr(tf, 'awscc_sqs_queue', 'tags'));
// the stack tags are taken off the tag managers after the render: the L1's own CloudFormation rendering in the same
// process has none; a forced second synth is not supported by the bridge (with or without stack tags)
run('stack-tags-after-synth', s => {
  stackTags(s);
  const q = new sqs.Queue(s, 'Q'); cdk.Tags.of(q).add('Own', 'o');
}, (tf, s) => {
  const l1 = cfn(s.node.findChild('Q'));
  let again: string;
  try { (s.node.root as cdk.App).synth({ force: true }); again = 'OK'; } catch (e: any) { again = String(e.message).split('\n')[0]; }
  return [attr(tf, 'awscc_sqs_queue', 'tags'), cdk.TagManager.of(l1)!.tagValues(), s.resolve((l1 as any)._toCloudFormation()).Resources[s.getLogicalId(l1)].Properties.Tags, again];
});
// the same "$"-before-token text in positions the bridge still renders itself (output, custom resource property)
run('dollar-before-token-bridge-owned', s => {
  const d = new sqs.Queue(s, 'D');
  new cdk.CfnOutput(s, 'O', { value: `a$${d.queueName}` });
  new cdk.CfnResource(s, 'C', { type: 'Custom::Thing', properties: { ServiceToken: d.queueArn, P: `a$${d.queueName}` } });
}, tf => [tf.output.O.value, Object.values<any>(tf.resource.cfncompat_custom_resource)[0].resource_properties.P]);
// a CFN number given as a string, and a bool as a string (CloudFormation coerces both)
run('scalar-coercion', s => { cfn(new sqs.Queue(s, 'Q')).addPropertyOverride('DelaySeconds', '30'); cfn(s.node.findChild('Q')).addPropertyOverride('FifoQueue', 'true'); }, tf => Object.values<any>(tf.resource.awscc_sqs_queue).map(q => [q.delay_seconds, q.fifo_queue]));
