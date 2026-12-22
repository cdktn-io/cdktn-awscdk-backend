/**
 * Round-2 defect probes (coverage first-error ranking after the Docker asset sweep). Usage: tsx probes-round2.ts <src|copy-of-src> <outdir>
 * Each case builds a tiny app, synthesizes it with the bridge and prints OK/ERROR plus what it checks:
 *  - token object keys (CfnJson, as EKS service accounts and IAM conditions build them; a BuildSpec keyed by an ARN);
 *  - Ref on AWS::Events::Rule (default bus, custom bus, imported bus) and the Name written where the template has none;
 *  - a Stage passed to aws-cdk-lib/pipelines addStage refused by name;
 *  - ec2.FlowLog DestinationOptions written in camelCase by the L2;
 *  - the function an event source mapping names;
 *  - values written in the form Cloud Control reads back are reported (the values themselves: probes-pipelines read-back-forms).
 * `validate-round2.sh` runs terraform/tofu validate on every case that synthesizes.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as events from 'aws-cdk-lib/aws-events';
import * as codebuild from 'aws-cdk-lib/aws-codebuild';
import * as codepipeline from 'aws-cdk-lib/aws-codepipeline';
import * as pipelines from 'aws-cdk-lib/pipelines';
import type { Construct } from 'constructs';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);

function run(name: string, f: (s: cdk.Stack, app: cdk.App) => any, show: (outdir: string, s: cdk.Stack) => any) {
  const outdir = path.join(outRoot, name);
  fs.rmSync(outdir, { recursive: true, force: true });
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1' }), context: { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' } } });
  try {
    const s = new cdk.Stack(app, 'P');
    f(s, app);
    app.synth();
    console.log(name, 'OK', JSON.stringify(show(outdir, s)));
  } catch (e: any) { console.log(name, "ERROR", String(e.message).split("\n")[0].slice(0, 300)); }
}
const tf = (outdir: string, stack = 'P') => JSON.parse(fs.readFileSync(path.join(outdir, 'terraform', 'stacks', stack, 'cdk.tf.json'), 'utf8'));
const types = (t: any) => Object.keys(t.resource ?? {}).sort();
const firstOf = (t: any, type: string) => Object.values<any>(t.resource[type])[0];
/** file assets in the stack's asset manifest (the CfnJson provider's handler must not be there) */
const fileAssets = (outdir: string) => {
  const f = path.join(outdir, 'P.assets.json');
  return fs.existsSync(f) ? Object.keys(JSON.parse(fs.readFileSync(f, 'utf8')).files ?? {}).length : 0;
};
const oidcIssuer = (s: cdk.Stack) => {
  const p = new iam.OidcProviderNative(s, 'Oidc', { url: 'https://oidc.example.com/id/ABC', clientIds: ['sts.amazonaws.com'], thumbprints: ['9e99a48a9960b14926bb7f3b02e22da2b0ab7280'] });
  return { p, issuer: cdk.Fn.select(1, cdk.Fn.split(':oidc-provider/', p.oidcProviderArn)) };
};

// 1. CfnJson with token keys in a trust policy, as aws-eks ServiceAccount builds it (18 harness apps)
run('cfnjson-oidc', s => {
  const { p, issuer } = oidcIssuer(s);
  const cond = new cdk.CfnJson(s, 'Cond', { value: { [`${issuer}:aud`]: 'sts.amazonaws.com', [`${issuer}:sub`]: 'system:serviceaccount:default:x' } });
  new iam.Role(s, 'R', { assumedBy: new iam.OpenIdConnectPrincipal(p as any).withConditions({ StringEquals: cond }) });
}, (o, s) => { const t = tf(o); return { types: types(t), trust: firstOf(t, 'awscc_iam_role').assume_role_policy_document, fileAssets: fileAssets(o), warnings: bridge.reportFor(s).warnings.filter((w: string) => w.includes('CfnJson')) }; });

// 1b. a key built from a CfnParameter (aws-iam/integ.condition-with-ref)
run('cfnjson-param', s => {
  const tag = new cdk.CfnParameter(s, 'PrincipalTag', { default: 'developer' });
  const cond = new cdk.CfnJson(s, 'Cond', { value: { [`aws:PrincipalTag/${tag.valueAsString}`]: 'true' } });
  new iam.Role(s, 'R', { assumedBy: new iam.AccountRootPrincipal().withConditions({ StringEquals: cond }) });
}, o => ({ trust: firstOf(tf(o), 'awscc_iam_role').assume_role_policy_document }));

// 1c. CfnJson without tokens, in a queue policy; a file asset of the app's own stays in the manifest
run('cfnjson-static', s => {
  new lambda.Function(s, 'Fn', { runtime: lambda.Runtime.NODEJS_22_X, handler: 'index.handler', code: lambda.Code.fromAsset(path.join(__dirname, 'apps', 'f-handler')) });
  const cond = new cdk.CfnJson(s, 'Cond', { value: { 'aws:SourceAccount': '111111111111' } });
  const q = new sqs.Queue(s, 'Q');
  q.addToResourcePolicy(new iam.PolicyStatement({ actions: ['sqs:SendMessage'], principals: [new iam.ServicePrincipal('sns.amazonaws.com')], resources: [q.queueArn], conditions: { StringEquals: cond } }));
}, o => { const t = tf(o); return { types: types(t), policy: firstOf(t, 'awscc_sqs_queue_inline_policy').policy_document, fileAssets: fileAssets(o) }; });

// 1d. Ref on a CfnJson: the custom resource is not emitted, so it has no physical id
run('cfnjson-ref', s => {
  const cond = new cdk.CfnJson(s, 'Cond', { value: { a: 'b' } });
  new sqs.Queue(s, 'Q', { queueName: (cond.node.findChild('Resource').node.defaultChild as cdk.CfnResource).ref });
}, o => tf(o));

// 1e. a BuildSpec object keyed by report group ARNs (aws-codebuild/integ.report-group): Stack.toJsonString, no CfnJson
run('buildspec-arn-key', s => {
  const rg = new codebuild.ReportGroup(s, 'Rg');
  new codebuild.Project(s, 'Pr', { buildSpec: codebuild.BuildSpec.fromObject({ version: '0.2', reports: { [rg.reportGroupArn]: { files: ['**/*'] } } }), grantReportGroupPermissions: false });
}, o => ({ buildSpec: firstOf(tf(o), 'awscc_codebuild_project').source.build_spec }));

// 2. Ref on AWS::Events::Rule (rule.ruleName): the rule name on the default bus, <bus>|<name> on any other bus
const ruleNameOut = (s: cdk.Stack, bus?: events.IEventBus) => {
  const r = new events.Rule(s, 'Rule', { eventBus: bus, eventPattern: { source: ['x'] } });
  new cdk.CfnOutput(s, 'RuleRef', { value: r.ruleName });
};
run('events-rule-default-bus', s => ruleNameOut(s), o => tf(o).output.RuleRef.value);
run('events-rule-custom-bus', s => ruleNameOut(s, new events.EventBus(s, 'Bus')), o => tf(o).output.RuleRef.value);
run('events-rule-imported-bus', s => ruleNameOut(s, events.EventBus.fromEventBusName(s, 'Bus', 'my-bus')), o => tf(o).output.RuleRef.value);

// 2b. Name of AWS::Events::Rule: Cloud Control fails to create a rule without one (live run 2026-12-18), so the bridge
// writes <stack name>-<logical id> (cut to 64 with a hash) when the template has none; a given Name, literal or token, stays
const ruleName = (o: string, s: cdk.Stack, stack = 'P') => ({
  names: Object.values<any>(tf(o, stack).resource.awscc_events_rule).map(r => r.name),
  losses: bridge.reportFor(s).losses.filter((l: string) => l.includes(' Name set to ')),
});
const rule = (s: Construct, id: string, props: events.RuleProps = {}) => new events.Rule(s, id, { eventPattern: { source: ['x'] }, ...props });
run('events-rule-name-generated', s => { rule(s, 'Rule'); rule(s, 'Other', { eventBus: new events.EventBus(s, 'Bus') }); }, ruleName);
run('events-rule-name-given', s => {
  rule(s, 'Literal', { ruleName: 'my-rule' });
  rule(s, 'Token', { ruleName: new cdk.CfnParameter(s, 'RuleName').valueAsString });
}, ruleName);
const LONG_STACK = 'construct-hub-live-with-a-long-stack-name';
let longStack: cdk.Stack;
run('events-rule-name-two-stacks', (s, app) => {
  rule(s, 'Rule');
  longStack = new cdk.Stack(app, LONG_STACK);
  rule(longStack, 'ConstructHubOrchestrationRegenerateAllDocumentationRule');
}, (o, s) => ({ P: ruleName(o, s).names, [LONG_STACK]: ruleName(o, longStack, LONG_STACK).names }));
run('events-rule-name-nested', s => { rule(new cdk.NestedStack(s, 'Child'), 'Rule'); }, o => ({ names: Object.values<any>(tf(o).resource.awscc_events_rule).map(r => r.name) }));

// 3. aws-cdk-lib/pipelines addStage: refused by name instead of pipelines' "should contain at least one Stack" (6+4 harness apps)
run('pipelines-stage', (s, app) => {
  const p = new pipelines.CodePipeline(s, 'Pipeline', { synth: new pipelines.ShellStep('Synth', { input: pipelines.CodePipelineSource.gitHub('o/r', 'main'), commands: ['true'] }) });
  const stage = new cdk.Stage(app, 'Beta');
  new sqs.Queue(new cdk.Stack(stage, 'App'), 'Q');
  p.addStage(stage);
}, o => tf(o));

// 3b. a pipeline whose waves hold steps only (pipelines/integ.pipeline-v2): no stage deployment, so not refused
run('pipelines-waves-only', s => {
  const p = new pipelines.CodePipeline(s, 'Pipeline', { selfMutation: false, synth: new pipelines.ShellStep('Synth', { input: pipelines.CodePipelineSource.gitHub('o/r', 'main'), commands: ['true'] }) });
  p.addWave('W', { post: [new pipelines.ShellStep('Step', { commands: ['true'] })] });
}, o => types(tf(o)));

// 4. ec2.FlowLog to S3 with destination options: the L2 writes DestinationOptions keys in camelCase
run('flowlog-destination-options', s => {
  const vpc = new ec2.Vpc(s, 'Vpc', { maxAzs: 1, natGateways: 0, subnetConfiguration: [{ name: 'p', subnetType: ec2.SubnetType.PUBLIC }] });
  vpc.addFlowLog('Fl', { destination: ec2.FlowLogDestination.toS3(new s3.Bucket(s, 'B'), undefined, { fileFormat: ec2.FlowLogFileFormat.PARQUET, hiveCompatiblePartitions: true, perHourPartition: true }) });
}, (o, s) => ({ destinationOptions: firstOf(tf(o), 'awscc_ec2_flow_log').destination_options, warnings: bridge.reportFor(s).warnings.filter((w: string) => w.includes('DestinationOptions')) }));

// 5. a value rewritten to its read-back form is a report warning naming the resource and property; one already in that form is not
const readBack = (s: cdk.Stack) => bridge.reportFor(s).warnings.filter((w: string) => w.includes('reads back')).map((w: string) => w.split(' written as ')[0]);
const buildProject = (s: cdk.Stack, id: string, encryptionKey: string) => new codebuild.CfnProject(s, id, {
  encryptionKey, serviceRole: 'arn:aws:iam::111111111111:role/build', artifacts: { type: 'NO_ARTIFACTS' }, source: { type: 'NO_SOURCE', buildSpec: 'version: 0.2' },
  environment: { type: 'LINUX_CONTAINER', computeType: 'BUILD_GENERAL1_SMALL', image: 'aws/codebuild/standard:7.0' },
});
run('read-back-codebuild-key', s => {
  buildProject(s, 'Alias', 'alias/aws/s3');
  buildProject(s, 'Arn', 'arn:aws:kms:us-east-1:111111111111:alias/aws/s3');
}, (_o, s) => readBack(s));
run('read-back-codepipeline-configuration', s => {
  const source = (name: string, configuration: any) => ({ name, actionTypeId: { category: 'Source', owner: 'AWS', provider: 'S3', version: '1' }, configuration, outputArtifacts: [{ name }] });
  new codepipeline.CfnPipeline(s, 'Pipe', { roleArn: 'arn:aws:iam::111111111111:role/pipe', artifactStore: { type: 'S3', location: 'artifacts' }, stages: [
    { name: 'Source', actions: [source('Scalars', { S3Bucket: 'src', S3ObjectKey: 'a.zip', PollForSourceChanges: false, Size: 1 }), source('Text', { S3Bucket: 'src', S3ObjectKey: 'b.zip', PollForSourceChanges: 'false' })] },
    { name: 'Approve', actions: [{ name: 'Ok', actionTypeId: { category: 'Approval', owner: 'AWS', provider: 'Manual', version: '1' } }] },
  ] });
}, (_o, s) => readBack(s));

// 6. an event source mapping names its function by ARN when it refers to a function of the module (nested stacks included);
// an alias, a version, a literal name and another stack's function stay what the app wrote
const fn = (scope: Construct, id: string) => new lambda.Function(scope, id, { runtime: lambda.Runtime.NODEJS_22_X, handler: 'index.handler', code: lambda.Code.fromInline('x') });
const mapping = (scope: Construct, id: string, target: lambda.IFunction) => new lambda.EventSourceMapping(scope, id, { target, eventSourceArn: 'arn:aws:sqs:us-east-1:111111111111:q' });
const functionNames = (o: string, stack = 'P') => Object.fromEntries(Object.entries<any>(tf(o, stack).resource.awscc_lambda_event_source_mapping).map(([k, v]) => [k, v.function_name]));
run('event-source-function-ref', s => {
  const f = fn(s, 'Fn');
  mapping(s, 'Ref', f);
  mapping(s, 'Alias', f.addAlias('live'));
  mapping(s, 'Version', f.currentVersion);
  new lambda.CfnEventSourceMapping(s, 'Arn', { functionName: f.functionArn, eventSourceArn: 'arn:aws:sqs:us-east-1:111111111111:q' });
  new lambda.CfnEventSourceMapping(s, 'Literal', { functionName: 'my-function', eventSourceArn: 'arn:aws:sqs:us-east-1:111111111111:q' });
}, (o, s) => ({ names: functionNames(o), reported: readBack(s) }));
run('event-source-function-nested', s => {
  const child = new cdk.NestedStack(s, 'Child');
  mapping(child, 'InChild', fn(s, 'ParentFn'));
  mapping(s, 'InParent', fn(child, 'ChildFn'));
}, o => functionNames(o));
run('event-source-function-nested-param', s => {
  const [a, b] = [fn(s, 'A'), fn(s, 'B')];
  new cdk.CfnCondition(s, 'Always', { expression: cdk.Fn.conditionEquals('x', 'x') });
  const child = new cdk.NestedStack(s, 'Child', { parameters: { Ssm: a.functionName, If: cdk.Fn.conditionIf('Always', a.functionName, b.functionName).toString() } });
  const param = (id: string, type: string) => new cdk.CfnParameter(child, id, { type }).valueAsString;
  const map = (id: string, functionName: string) => new lambda.CfnEventSourceMapping(child, id, { functionName, eventSourceArn: 'arn:aws:sqs:us-east-1:111111111111:q' });
  map('FromSsm', param('Ssm', 'AWS::SSM::Parameter::Value<String>'));
  map('FromIf', param('If', 'String'));
}, o => functionNames(o));
let consumer: cdk.Stack;
run('event-source-function-other-stack', (s, app) => {
  consumer = new cdk.Stack(app, 'Consumer');
  mapping(consumer, 'Map', fn(s, 'Fn'));
}, o => ({ names: functionNames(o, 'Consumer'), reported: readBack(consumer) }));
