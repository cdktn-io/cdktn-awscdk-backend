/**
 * Nested-stack (flattened) probes. Usage: tsx probes-nested.ts <src|copy-of-src> <outdir>
 * Each case builds a small app twice: with the bridge (Terraform JSON) and with the stock CloudFormation backend
 * (the reference: which values cross the boundary, and the stock tree.json). It prints OK/ERROR plus static checks:
 * the Terraform addresses, the references that replace nested Parameters/Outputs, and whether tree.json has exactly
 * the stock paths and construct types. `validate-nested.sh` runs terraform/tofu validate on every <outdir>/<case>/terraform output.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3assets from 'aws-cdk-lib/aws-s3-assets';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import { Fn, Aws, CfnCondition, CfnParameter, CfnOutput, CustomResource, NestedStack, RemovalPolicy } from 'aws-cdk-lib';
import type { Construct } from 'constructs';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);
fs.mkdirSync(outRoot, { recursive: true });

const CTX = { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' } };
const PIN = '@cdktn/bridge:parameterValues';

/** the paths and construct types of a tree.json, without the DefaultStackSynthesizer's bootstrap-version constructs (absent under every bridge stack) */
const BOOTSTRAP = /\/(BootstrapVersion|CheckBootstrapVersion) /;
function treePaths(file: string): string[] {
  const out: string[] = [];
  const walk = (n: any, p: string) => { for (const [k, v] of Object.entries<any>(n.children ?? {})) { out.push(`${p}/${k} ${v.constructInfo?.fqn ?? '-'}`); walk(v, `${p}/${k}`); } };
  walk(JSON.parse(fs.readFileSync(file, 'utf8')).tree, '');
  return out.filter(p => !BOOTSTRAP.test(p)).sort();
}

function run(name: string, build: (app: cdk.App) => cdk.Stack, check: (tf: any, root: cdk.Stack, cfn: any) => any, opts: { context?: any } = {}) {
  const outdir = path.join(outRoot, name);
  const cfnOut = path.join(outRoot, `${name}.cfn`);
  fs.rmSync(outdir, { recursive: true, force: true });
  fs.rmSync(cfnOut, { recursive: true, force: true });
  let cfn: any;
  try {
    const capp = new cdk.App({ outdir: cfnOut, context: { ...CTX, ...opts.context } });
    const cs = build(capp);
    capp.synth();
    cfn = { root: JSON.parse(fs.readFileSync(path.join(cfnOut, `${cs.artifactId}.template.json`), 'utf8')), dir: cfnOut };
  } catch (e: any) { cfn = { error: String(e.message).split('\n')[0] }; }
  try {
    const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1' }), context: { ...CTX, ...opts.context } });
    const s = build(app);
    app.synth();
    const dir = path.join(outdir, 'terraform', 'stacks');
    const stacks = fs.readdirSync(dir);
    const tf = JSON.parse(fs.readFileSync(path.join(dir, stacks[0], 'cdk.tf.json'), 'utf8'));
    const tree = cfn.error ? 'no CFN reference' : JSON.stringify(treePaths(path.join(outdir, 'tree.json'))) === JSON.stringify(treePaths(path.join(cfnOut, 'tree.json'))) ? 'stock' : 'DIFFERS';
    const files = fs.readdirSync(outdir).filter(f => f.endsWith('.template.json') || f.endsWith('.nested.template.json'));
    console.log(name, 'OK', JSON.stringify({ stacks, tree, cfnTemplates: files.length, ...check(tf, s, cfn) }));
  } catch (e: any) { console.log(name, 'ERROR', String(e.message).split('\n')[0].slice(0, 400)); }
}
const res = (tf: any, type: string) => tf.resource?.[type] ?? {};
const addresses = (tf: any) => Object.entries<any>(tf.resource ?? {}).flatMap(([t, rs]) => Object.keys(rs).map(n => `${t}.${n}`)).sort();
const data = (tf: any) => Object.entries<any>(tf.data ?? {}).flatMap(([t, rs]) => Object.keys(rs).map(n => `${t}.${n}`)).sort();
/** the CFN templates of the nested stacks (stock synth): <outdir>/*.nested.template.json */
const nestedTemplates = (cfn: any) => fs.readdirSync(cfn.dir).filter(f => f.endsWith('.nested.template.json')).map(f => JSON.parse(fs.readFileSync(path.join(cfn.dir, f), 'utf8')));
const cfnStackLids = (t: any) => Object.entries<any>(t.Resources).filter(([, r]) => r.Type === 'AWS::CloudFormation::Stack').map(([k]) => k);

class Child extends NestedStack {
  constructor(scope: Construct, id: string, props?: cdk.NestedStackProps) { super(scope, id, props); }
}
const queuePolicyDoc = (arn: string) => new iam.PolicyDocument({ statements: [new iam.PolicyStatement({ actions: ['s3:GetObject'], resources: [arn] })] });

// 1. parameter pass-down: a parent resource attribute used in the child becomes the parent's expression (no variable)
run('param-down', app => {
  const p = new cdk.Stack(app, 'Parent');
  const bucket = new s3.CfnBucket(p, 'Bucket');
  const n = new Child(p, 'Child');
  new sqs.CfnQueue(n, 'Queue', { queueName: Fn.join('-', [bucket.ref, 'q']) });
  return p;
}, (tf, _s, cfn) => ({
  addresses: addresses(tf), variables: Object.keys(tf.variable ?? {}), outputs: Object.keys(tf.output ?? {}),
  queueName: Object.values<any>(res(tf, 'awscc_sqs_queue'))[0].queue_name,
  cfnNestedParameters: cfn.root ? Object.keys(cfn.root.Resources[cfnStackLids(cfn.root)[0]].Properties.Parameters ?? {}) : null,
}));

// 2. output pass-up: a child attribute used in the parent becomes the child's expression (no output)
run('output-up', app => {
  const p = new cdk.Stack(app, 'Parent');
  const n = new Child(p, 'Child');
  const q = new sqs.CfnQueue(n, 'Queue');
  new sns.CfnTopic(p, 'Topic', { displayName: q.attrArn });
  new CfnOutput(p, 'QueueUrl', { value: q.ref });
  return p;
}, (tf, _s, cfn) => ({
  addresses: addresses(tf), outputs: tf.output,
  topicDisplayName: Object.values<any>(res(tf, 'awscc_sns_topic'))[0].display_name,
  cfnNestedOutputs: cfn.root ? nestedTemplates(cfn).flatMap(t => Object.keys(t.Outputs ?? {})) : null,
}));

// 3. two-way: parent -> child -> parent (the shape a root-module split cannot express)
run('two-way', app => {
  const p = new cdk.Stack(app, 'Parent');
  const bucket = new s3.CfnBucket(p, 'Bucket');
  const n = new Child(p, 'Child');
  const role = new iam.CfnRole(n, 'Reader', {
    assumeRolePolicyDocument: { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: 'lambda.amazonaws.com' } }] },
    policies: [{ policyName: 'read', policyDocument: queuePolicyDoc(Fn.join('', [bucket.attrArn, '/*'])) }],
  });
  new sqs.CfnQueue(p, 'Audit', { queueName: Fn.select(1, Fn.split('/', role.attrArn)) });
  return p;
}, tf => {
  const role = Object.values<any>(res(tf, 'awscc_iam_role'))[0];
  return { addresses: addresses(tf), rolePolicy: role.policies, auditQueueName: res(tf, 'awscc_sqs_queue').Audit.queue_name };
});

// 4. nested in nested: a root value passed two levels down, a grandchild value read by the root, siblings
run('nested-in-nested', app => {
  const p = new cdk.Stack(app, 'Parent');
  const bucket = new s3.CfnBucket(p, 'Bucket');
  const mid = new Child(p, 'Mid');
  const deep = new Child(mid, 'Deep');
  const dq = new sqs.CfnQueue(deep, 'DeepQueue', { queueName: Fn.join('-', [bucket.ref, 'deep']) });
  new sqs.CfnQueue(mid, 'MidQueue', { queueName: Fn.join('-', [dq.attrQueueName, 'mid']) });
  const sib = new Child(p, 'Sibling');
  new sns.CfnTopic(sib, 'SibTopic', { displayName: dq.attrArn }); // grandchild of a sibling: up two, down one
  new sns.CfnTopic(p, 'RootTopic', { displayName: dq.attrArn });
  return p;
}, (tf, s) => ({
  addresses: addresses(tf), nestedStacks: bridge.reportFor(s).nestedStacks,
  midQueueName: Object.entries<any>(res(tf, 'awscc_sqs_queue')).find(([k]) => k.endsWith('_MidQueue'))?.[1].queue_name,
  sibTopic: Object.entries<any>(res(tf, 'awscc_sns_topic')).find(([k]) => k.endsWith('_SibTopic'))?.[1].display_name,
  rootTopic: res(tf, 'awscc_sns_topic').RootTopic.display_name,
}));

// 5. DependsOn: on a nested stack (every child resource), from a nested stack (each child resource), nested to nested
run('depends-on', app => {
  const p = new cdk.Stack(app, 'Parent');
  const first = new s3.CfnBucket(p, 'First');
  const a = new Child(p, 'A');
  new sqs.CfnQueue(a, 'Q1'); new sqs.CfnQueue(a, 'Q2');
  const b = new Child(p, 'B');
  new sns.CfnTopic(b, 'T');
  const last = new s3.CfnBucket(p, 'Last');
  last.node.addDependency(a); // Last waits for all of A
  a.node.addDependency(first); // all of A waits for First
  b.node.addDependency(a); // all of B waits for all of A
  return p;
}, (tf, _s, cfn) => {
  const dep = (t: string, n: string) => res(tf, t)[n]?.depends_on;
  const names = (t: string) => Object.keys(res(tf, t));
  return {
    last: dep('awscc_s3_bucket', 'Last'),
    aQueues: Object.fromEntries(names('awscc_sqs_queue').map(n => [n, dep('awscc_sqs_queue', n)])),
    bTopic: Object.fromEntries(names('awscc_sns_topic').map(n => [n, dep('awscc_sns_topic', n)])),
    cfnDependsOn: cfn.root ? Object.fromEntries(Object.entries<any>(cfn.root.Resources).filter(([, r]) => r.DependsOn).map(([k, r]) => [k, r.DependsOn])) : null,
  };
});

// 6. conditions on nested parameters: a root parameter with a default feeds a nested parameter
const conditional = (app: cdk.App) => {
  const p = new cdk.Stack(app, 'Parent');
  const stage = new CfnParameter(p, 'Stage', { default: 'dev' });
  const n = new Child(p, 'Child', { parameters: { Stage: stage.valueAsString } });
  const ns = new CfnParameter(n, 'Stage', { type: 'String' });
  const isProd = new CfnCondition(n, 'IsProd', { expression: Fn.conditionEquals(ns.valueAsString, 'prod') });
  const notProd = new CfnCondition(n, 'NotProd', { expression: Fn.conditionNot(Fn.conditionEquals(ns.valueAsString, 'prod')) });
  new sqs.CfnQueue(n, 'Main', { visibilityTimeout: Fn.conditionIf(isProd.logicalId, 300, 30) as any });
  const extra = new sqs.CfnQueue(n, 'Extra'); extra.cfnOptions.condition = notProd;
  return p;
};
run('cond-unpinned-gating', conditional, () => 'unexpected');
for (const v of ['prod', 'dev']) {
  run(`cond-pinned-${v}`, conditional, (tf, s) => ({
    queues: Object.keys(res(tf, 'awscc_sqs_queue')), variables: Object.keys(tf.variable ?? {}), locals: tf.locals ?? null,
    main: Object.entries<any>(res(tf, 'awscc_sqs_queue')).find(([k]) => k.endsWith('_Main'))?.[1].visibility_timeout,
    childConditions: bridge.reportFor(s.node.findAll().find((c: any) => NestedStack.isNestedStack(c))).conditions,
  }), { context: { [PIN]: { Stage: v } } });
}
// an Fn::If on a nested parameter stays deploy-time without a pin (a local in the flat module, fed by the root variable)
run('cond-unpinned-if', app => {
  const p = new cdk.Stack(app, 'Parent');
  const stage = new CfnParameter(p, 'Stage', { default: 'dev' });
  const n = new Child(p, 'Child', { parameters: { Stage: stage.valueAsString } });
  const ns = new CfnParameter(n, 'Stage', { type: 'String' });
  const isProd = new CfnCondition(n, 'IsProd', { expression: Fn.conditionEquals(ns.valueAsString, 'prod') });
  new sqs.CfnQueue(n, 'Main', { visibilityTimeout: Fn.conditionIf(isProd.logicalId, 300, 30) as any });
  return p;
}, tf => ({ variables: Object.keys(tf.variable ?? {}), locals: tf.locals, main: Object.values<any>(res(tf, 'awscc_sqs_queue'))[0].visibility_timeout }));
// a nested parameter the parent does not pass: its Default is a synth-time constant (nobody can override it)
run('cond-nested-default', app => {
  const p = new cdk.Stack(app, 'Parent');
  const n = new Child(p, 'Child');
  const ns = new CfnParameter(n, 'Mode', { default: 'lite' });
  const full = new CfnCondition(n, 'IsFull', { expression: Fn.conditionEquals(ns.valueAsString, 'full') });
  const q = new sqs.CfnQueue(n, 'FullOnly'); q.cfnOptions.condition = full;
  new sqs.CfnQueue(n, 'Always', { queueName: Fn.join('-', ['q', ns.valueAsString]) });
  return p;
}, tf => ({ queues: Object.keys(res(tf, 'awscc_sqs_queue')), always: Object.values<any>(res(tf, 'awscc_sqs_queue'))[0].queue_name }));
// the CfnStack itself gated by a root condition that is false with the pin: the whole nested stack is absent
run('cond-gated-nested-stack', app => {
  const p = new cdk.Stack(app, 'Parent');
  const stage = new CfnParameter(p, 'Stage', { default: 'dev' });
  const prod = new CfnCondition(p, 'IsProd', { expression: Fn.conditionEquals(stage.valueAsString, 'prod') });
  const n = new Child(p, 'ProdOnly');
  new sqs.CfnQueue(n, 'Q');
  n.nestedStackResource!.cfnOptions.condition = prod;
  new sqs.CfnQueue(p, 'RootQ');
  return p;
}, tf => ({ addresses: addresses(tf) }), { context: { [PIN]: { Stage: 'dev' } } });

// 7. pseudo parameters inside a nested stack, the nested stack's name/id seen from the parent, a custom resource
run('pseudo-and-custom-resource', app => {
  const p = new cdk.Stack(app, 'Parent');
  const n = new Child(p, 'Child');
  new sqs.CfnQueue(n, 'Named', { queueName: Fn.join('-', [Aws.STACK_NAME, 'q']), kmsMasterKeyId: Aws.STACK_ID });
  new sqs.CfnQueue(n, 'Regional', { queueName: Fn.join('-', [Aws.REGION, Aws.ACCOUNT_ID]) });
  new CustomResource(n, 'Cr', { serviceToken: 'arn:aws:lambda:us-east-1:000000000000:function:h', properties: { In: 'x' } });
  new sqs.CfnQueue(p, 'Seen', { queueName: n.stackName, kmsMasterKeyId: n.stackId });
  return p;
}, (tf, s) => {
  const q = res(tf, 'awscc_sqs_queue');
  const named = Object.entries<any>(q).find(([k]) => k.endsWith('_Named'))![1];
  const cr = Object.values<any>(res(tf, 'cfncompat_custom_resource'))[0];
  return { data: data(tf), pseudo: tf.data.cfncompat_pseudo_parameters, named, regional: Object.entries<any>(q).find(([k]) => k.endsWith('_Regional'))![1].queue_name,
    seen: q.Seen, crStackId: cr.stack_id, crLogicalId: cr.logical_resource_id, responseBuckets: Object.keys(res(tf, 'awscc_s3_bucket')), nestedStacks: bridge.reportFor(s).nestedStacks };
});

// 8. removal policy of the nested stack inherited by its resources; tags; a file asset in the nested stack; a sibling's output passed down
run('retain-tags-asset', app => {
  const p = new cdk.Stack(app, 'Parent');
  cdk.Tags.of(p).add('team', 'platform');
  const n = new Child(p, 'Child');
  cdk.Tags.of(n).add('layer', 'inner');
  (n.nestedStackResource as cdk.CfnResource).applyRemovalPolicy(RemovalPolicy.RETAIN);
  new sqs.CfnQueue(n, 'Kept');
  const dir = path.join(outRoot, 'asset-src'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'a.txt'), 'x\n');
  const a = new s3assets.Asset(n, 'File', { path: dir });
  new sqs.CfnQueue(n, 'UsesAsset', { queueName: Fn.select(0, Fn.split('.', a.s3ObjectKey)) });
  const other = new Child(p, 'Other');
  new sns.CfnTopic(other, 'T', { displayName: Fn.select(0, Fn.split('.', a.s3ObjectKey)) });
  return p;
}, (tf, s) => ({
  kept: Object.entries<any>(res(tf, 'awscc_sqs_queue')).find(([k]) => k.endsWith('_Kept'))?.[1].tags,
  losses: bridge.reportFor(s).losses.filter((l: string) => /Retain|dropped/.test(l)).length,
  childLosses: bridge.reportFor(s.node.findAll().find((c: any) => NestedStack.isNestedStack(c) && c.node.id === 'Child')).losses,
  rootAssets: bridge.reportFor(s).assets.length, assetManifest: bridge.reportFor(s).assetManifest,
  otherTopic: Object.values<any>(res(tf, 'awscc_sns_topic'))[0].display_name,
}));

// 9. loud: a nested parameter without a value from the parent and without a Default
run('loud-param-no-value', app => {
  const p = new cdk.Stack(app, 'Parent');
  const n = new Child(p, 'Child');
  const x = new CfnParameter(n, 'Unset', { type: 'String' });
  new sqs.CfnQueue(n, 'Q', { queueName: x.valueAsString });
  return p;
}, () => 'unexpected');

// ---- verifier round: fixes to the first flattening (each case differs before the fix)

// 10. AWS-specific list types (List<AWS::EC2::Subnet::Id> ...) are lists like CommaDelimitedList: passed text and a Default split,
// Fn::Select and Fn::Join take the list (before: the raw text "subnet-1,subnet-2", which cfncompat select rejects)
run('aws-list-param', app => {
  const p = new cdk.Stack(app, 'Parent');
  const n = new Child(p, 'Child', { parameters: { Subnets: 'subnet-1,subnet-2' } });
  const sub = new CfnParameter(n, 'Subnets', { type: 'List<AWS::EC2::Subnet::Id>' });
  const sgs = new CfnParameter(n, 'Groups', { type: 'List<AWS::EC2::SecurityGroup::Id>', default: 'sg-1,sg-2' });
  new sqs.CfnQueue(n, 'Q', { queueName: Fn.join('-', [Fn.select(1, sub.valueAsList), Fn.select(0, sgs.valueAsList)]) });
  new sns.CfnTopic(n, 'T', { displayName: Fn.join('+', sub.valueAsList) });
  return p;
}, tf => ({ queueName: Object.values<any>(res(tf, 'awscc_sqs_queue'))[0].queue_name, topic: Object.values<any>(res(tf, 'awscc_sns_topic'))[0].display_name }));
// top level: the variable is list(string) (before: string) and Ref is the list; a nested parameter fed by it gets the list
run('aws-list-param-top', app => {
  const p = new cdk.Stack(app, 'Parent');
  const sub = new CfnParameter(p, 'Subnets', { type: 'List<AWS::EC2::Subnet::Id>', default: 'subnet-1,subnet-2' });
  new sqs.CfnQueue(p, 'Q', { queueName: Fn.select(1, sub.valueAsList) });
  const n = new Child(p, 'Child', { parameters: { Subnets: Fn.join(',', sub.valueAsList) } });
  const ns = new CfnParameter(n, 'Subnets', { type: 'List<AWS::EC2::Subnet::Id>' });
  new sns.CfnTopic(n, 'T', { displayName: Fn.select(0, ns.valueAsList) });
  return p;
}, (tf, s) => ({ variable: tf.variable, queueName: res(tf, 'awscc_sqs_queue').Q.queue_name, topic: Object.values<any>(res(tf, 'awscc_sns_topic'))[0].display_name, losses: bridge.reportFor(s).losses }));
// a pin for a list-typed parameter: CFN text "a,b" or a JSON list is the list (before: the text stayed a string)
run('aws-list-param-pinned', app => {
  const p = new cdk.Stack(app, 'Parent');
  const sub = new CfnParameter(p, 'Subnets', { type: 'List<AWS::EC2::Subnet::Id>' });
  const names = new CfnParameter(p, 'Names', { type: 'CommaDelimitedList' });
  const n = new Child(p, 'Child', { parameters: { Subnets: Fn.join(',', sub.valueAsList) } });
  const ns = new CfnParameter(n, 'Subnets', { type: 'List<AWS::EC2::Subnet::Id>' });
  const two = new CfnCondition(n, 'HasTwo', { expression: Fn.conditionEquals(Fn.select(1, ns.valueAsList), 'subnet-2') });
  const q = new sqs.CfnQueue(n, 'OnlyWithTwo'); q.cfnOptions.condition = two;
  new sqs.CfnQueue(p, 'Q', { queueName: Fn.join('-', [Fn.select(1, sub.valueAsList), Fn.select(1, names.valueAsList)]) });
  return p;
}, tf => ({ variables: Object.keys(tf.variable ?? {}), queues: Object.keys(res(tf, 'awscc_sqs_queue')), queueName: res(tf, 'awscc_sqs_queue').Q.queue_name }),
{ context: { [PIN]: { Subnets: 'subnet-1,subnet-2', Names: ['a', 'b'] } } });

// 11. a nested output whose Condition is deploy-time: dropped with a loss when nothing reads it (before: synth error);
// read by the parent it stays a loud error
const condOutput = (read: boolean) => (app: cdk.App) => {
  const p = new cdk.Stack(app, 'Parent');
  const stage = new CfnParameter(p, 'Stage', { default: 'dev' });
  const n = new Child(p, 'Child', { parameters: { S: stage.valueAsString } });
  const s = new CfnParameter(n, 'S');
  const isDev = new CfnCondition(n, 'IsDev', { expression: Fn.conditionEquals(s.valueAsString, 'dev') });
  const q = new sqs.CfnQueue(n, 'Q');
  const o = new CfnOutput(n, 'QArn', { value: q.attrArn, condition: isDev });
  if (read) { new sns.CfnTopic(p, 'Reader', { displayName: n.nestedStackResource!.getAtt(`Outputs.${n.resolve(o.logicalId)}`).toString() }); }
  return p;
};
run('cond-output-unread', condOutput(false), (tf, s) => ({
  addresses: addresses(tf), outputs: tf.output ?? null,
  childLosses: bridge.reportFor(s.node.findAll().find((c: any) => NestedStack.isNestedStack(c))).losses,
}));
run('cond-output-read', condOutput(true), () => 'unexpected');

// 12. policies of the nested stack: UpdateReplacePolicy is not inherited (CloudFormation applies it to the stack resource
// only), DeletionPolicy Retain is; Snapshot is inherited only by types that support it (before: every child got both)
run('policies', app => {
  const p = new cdk.Stack(app, 'Parent');
  const a = new Child(p, 'Replace');
  (a.nestedStackResource as cdk.CfnResource).cfnOptions.updateReplacePolicy = cdk.CfnDeletionPolicy.RETAIN;
  new sqs.CfnQueue(a, 'Q');
  const b = new Child(p, 'Snap');
  (b.nestedStackResource as cdk.CfnResource).cfnOptions.deletionPolicy = cdk.CfnDeletionPolicy.SNAPSHOT;
  // the stock validator rejects Snapshot on AWS::CloudFormation::Stack (F3016); acknowledged to keep the probe output to one line
  cdk.Validations.of(b.nestedStackResource!).acknowledge({ id: 'CloudFormation-Validate::F3016', reason: 'probe of the flattened inheritance' });
  new sqs.CfnQueue(b, 'Q');
  new ec2.CfnVolume(b, 'Vol', { availabilityZone: 'us-east-1a', size: 1 });
  return p;
}, (tf, s) => ({
  addresses: addresses(tf), lifecycle: addresses(tf).filter(a => JSON.stringify(res(tf, a.split('.')[0])[a.split('.')[1]]).includes('lifecycle')),
  rootLosses: bridge.reportFor(s).losses.filter((l: string) => /Policy/.test(l)),
  childLosses: Object.fromEntries(s.node.findAll().filter((c: any) => NestedStack.isNestedStack(c)).map((c: any) => [c.node.id, bridge.reportFor(c).losses])),
}));

// 13. DependsOn on a nested stack without resources, and on one a false Condition removes: no `depends_on: []` (before: emitted)
run('depends-on-empty', app => {
  const p = new cdk.Stack(app, 'Parent');
  const stage = new CfnParameter(p, 'Stage', { default: 'dev' });
  const prod = new CfnCondition(p, 'IsProd', { expression: Fn.conditionEquals(stage.valueAsString, 'prod') });
  const empty = new Child(p, 'Empty');
  const gated = new Child(p, 'Gated'); new sqs.CfnQueue(gated, 'Q');
  gated.nestedStackResource!.cfnOptions.condition = prod;
  const after = new s3.CfnBucket(p, 'After');
  after.node.addDependency(empty, gated);
  // the stock validator flags the DependsOn on a conditional resource (E3005, W2502); the bridge drops it with a warning
  cdk.Validations.of(after).acknowledge({ id: 'CloudFormation-Validate::E3005', reason: 'probe' }, { id: 'CloudFormation-Validate::W2502', reason: 'probe' });
  return p;
}, tf => ({ addresses: addresses(tf), after: res(tf, 'awscc_s3_bucket').After }), { context: { [PIN]: { Stage: 'dev' } } });

// 14. names: a clash is possible in contrived code (a top-level IAM::Policy whose logical id is the nested prefix, so its
// decomposed `<lid>_Roles` equals the nested RolePolicy `Roles`): the duplicate-address check fails the synth loudly
run('decompose-clash', app => {
  const p = new cdk.Stack(app, 'Parent');
  const n = new Child(p, 'Child');
  const doc = { Statement: [{ Effect: 'Allow', Action: 's3:*', Resource: '*' }] };
  const role = new iam.CfnRole(p, 'R', { assumeRolePolicyDocument: { Statement: [{ Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: 'lambda.amazonaws.com' } }] } });
  const pol = new iam.CfnPolicy(p, 'Pol', { policyName: 'x', roles: [role.ref], policyDocument: doc });
  pol.overrideLogicalId(cdk.Names.uniqueId(n));
  new iam.CfnRolePolicy(n, 'RP', { roleName: role.ref, policyName: 'y', policyDocument: doc }).overrideLogicalId('Roles');
  return p;
}, () => 'unexpected');

// ---- nested stack names and ids

// 15. AWS::StackName of a nested stack: `<parent name>-<CfnStack logical id>`, cut to 128 characters ending in a short
// hash of the whole name when longer (a nested stack inside it starts from the cut name); AWS::StackId follows the name
run('long-stack-name', app => {
  const p = new cdk.Stack(app, 'Parent', { stackName: `p${'x'.repeat(99)}` });
  const n = new Child(p, 'ChildWithAFairlyLongConstructId');
  new sqs.CfnQueue(n, 'Q', { queueName: Aws.STACK_NAME });
  const deep = new Child(n, 'Deeper');
  new sqs.CfnQueue(deep, 'Q', { queueName: Aws.STACK_NAME });
  return p;
}, (tf, s) => ({
  nestedStacks: Object.fromEntries(s.node.findAll().filter((c: any) => NestedStack.isNestedStack(c)).map((c: any) => [c.node.path, bridge.reportFor(c.nestedStackParent).nestedStacks])),
  pseudoStackNames: Object.fromEntries(Object.entries<any>(tf.data.cfncompat_pseudo_parameters).map(([k, d]) => [k, `${d.stack_name} (${d.stack_name.length})`])),
}));

// 16. an AWS::CloudFormation::Stack the app builds itself (its own TemplateURL, not a NestedStack): stays
// awscc_cloudformation_stack, with a report warning that CloudFormation is in the deploy path
run('app-built-cfn-stack', app => {
  const p = new cdk.Stack(app, 'Parent');
  new cdk.CfnStack(p, 'Legacy', { templateUrl: 'https://s3.amazonaws.com/templates/legacy.json', parameters: { Env: 'dev' } });
  return p;
}, (tf, s) => ({ addresses: addresses(tf), stack: res(tf, 'awscc_cloudformation_stack').Legacy, warnings: bridge.reportFor(s).warnings, losses: bridge.reportFor(s).losses }));

// 17. stack tags through the chain: root's, then the CfnStack's Tags, then the nested stack's own; rendered per type
// by each L1's tag manager (a list on SQS, the UserPoolTags map on Cognito), below the resource's own tags
run('stack-tags-chain', app => {
  const p = new cdk.Stack(app, 'Parent', { tags: { Project: 'p', Team: 'root', Layer: 'root' } });
  new sqs.CfnQueue(p, 'RootQ');
  const n = new Child(p, 'Child');
  (n.nestedStackResource as cdk.CfnStack).tags.setTag('Team', 'cfnstack');
  n.tags.setTag('Layer', 'inner');
  new sqs.CfnQueue(n, 'ChildQ');
  new cognito.CfnUserPool(n, 'Pool', { userPoolTags: { Team: 'pool' } });
  const g = new Child(n, 'Grand');
  new sqs.CfnQueue(g, 'GrandQ');
  return p;
}, (tf, s, cfn) => ({
  queues: Object.fromEntries(Object.entries<any>(res(tf, 'awscc_sqs_queue')).map(([k, r]) => [k.replace(/^.*_/, ''), r.tags])),
  pool: Object.values<any>(res(tf, 'awscc_cognito_user_pool'))[0].user_pool_tags,
  cfnRootQueueTags: cfn.root?.Resources?.RootQ?.Properties?.Tags ?? null,
  losses: bridge.reportFor(s).losses,
}));

// 18. SSM-typed parameters in nested stacks (`valueForTypedStringParameterV2(nested, ...)`): one data source in the
// flattened module per type and name, shared across nested stacks; a name the parent passes is read as given
run('nested-ssm-parameters', app => {
  const p = new cdk.Stack(app, 'Parent');
  const a = new Child(p, 'A');
  const b = new Child(p, 'B');
  const ssm = require('aws-cdk-lib/aws-ssm');
  new sqs.CfnQueue(a, 'Q', { queueName: ssm.StringParameter.valueForTypedStringParameterV2(a, '/net/sg-id') });
  new sqs.CfnQueue(b, 'Q', { queueName: ssm.StringParameter.valueForTypedStringParameterV2(b, '/net/sg-id') });
  new sqs.CfnQueue(b, 'Q2', { queueName: ssm.StringParameter.valueForTypedStringParameterV2(b, '/net/vpc-id', ssm.ParameterValueType.AWS_EC2_VPC_ID) });
  const passed = new CfnParameter(b, 'Named', { type: 'AWS::SSM::Parameter::Value<String>', default: '/unused' });
  (b.nestedStackResource as cdk.CfnStack).parameters = { Named: new CfnParameter(p, 'Path', { default: '/from/parent' }).valueAsString };
  new sqs.CfnQueue(b, 'Q3', { queueName: passed.valueAsString });
  return p;
}, tf => ({
  data: Object.fromEntries(Object.entries<any>(tf.data.cfncompat_ssm_parameter_value).map(([k, d]) => [k, { name: d.name, value_type: d.value_type }])),
  queueNames: Object.fromEntries(Object.entries<any>(res(tf, 'awscc_sqs_queue')).map(([k, r]) => [k, r.queue_name])),
  variables: Object.keys(tf.variable ?? {}),
}));
