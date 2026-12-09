/** fromCfn switch probes. Usage: tsx probes-fromcfn.ts <src|copy-of-src> <outdir> — same cases on either bridge. */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as glue from 'aws-cdk-lib/aws-glue';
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
// stack tags merged into a map-shaped (SSM, "<s>") and a list-shaped (SQS, "[@1]") Tags; resource tags win
run('stack-tags', s => {
  s.tags.setTag('Project', 'p'); s.tags.setTag('Team', 'stack'); // stack-level only, no aspect (like Stack props.tags)
  const p = new ssm.StringParameter(s, 'Par', { stringValue: 'v' }); cdk.Tags.of(p).add('Team', 'res');
  const q = new sqs.Queue(s, 'Q'); cdk.Tags.of(q).add('Team', 'res');
}, tf => [Object.values<any>(tf.resource.awscc_ssm_parameter)[0].tags, Object.values<any>(tf.resource.awscc_sqs_queue)[0].tags]);
// stack tags merged into free-form JSON ("j") Tags of a taggable L1 (ApiGatewayV2 stages); a JSON-text value and
// an untaggable L1 (Glue::CustomEntityType, `taggable: false` in its CloudFormation schema) stay losses
run('stack-tags-json', s => {
  s.tags.setTag('Project', 'p'); s.tags.setTag('Team', 'stack');
  const api = new apigwv2.HttpApi(s, 'Api'); // $default stage without resource tags
  new apigwv2.CfnStage(s, 'Tagged', { apiId: api.apiId, stageName: 'v1', tags: { Team: 'res' } });
  new apigwv2.CfnStage(s, 'Text', { apiId: api.apiId, stageName: 'v2' }).addPropertyOverride('Tags', '{"Team":"res"}');
  new glue.CfnCustomEntityType(s, 'Cet', { name: 'c', regexString: 'x' });
}, (tf, s) => [Object.values<any>(tf.resource.awscc_apigatewayv2_stage).map(r => r.tags), Object.values<any>(tf.resource.awscc_glue_custom_entity_type)[0].tags ?? null, reportFor(s).losses]);
// the same "$"-before-token text in positions the bridge still renders itself (output, custom resource property)
run('dollar-before-token-bridge-owned', s => {
  const d = new sqs.Queue(s, 'D');
  new cdk.CfnOutput(s, 'O', { value: `a$${d.queueName}` });
  new cdk.CfnResource(s, 'C', { type: 'Custom::Thing', properties: { ServiceToken: d.queueArn, P: `a$${d.queueName}` } });
}, tf => [tf.output.O.value, Object.values<any>(tf.resource.cfncompat_custom_resource)[0].resource_properties.P]);
// a CFN number given as a string, and a bool as a string (CloudFormation coerces both)
run('scalar-coercion', s => { cfn(new sqs.Queue(s, 'Q')).addPropertyOverride('DelaySeconds', '30'); cfn(s.node.findChild('Q')).addPropertyOverride('FifoQueue', 'true'); }, tf => Object.values<any>(tf.resource.awscc_sqs_queue).map(q => [q.delay_seconds, q.fifo_queue]));
