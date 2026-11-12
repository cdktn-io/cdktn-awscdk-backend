/**
 * Cross-stack reference probes (design B1). Usage: tsx probes-crossstack.ts <src|copy-of-src> <outdir>
 * Each case builds a multi-stack app twice: with the bridge (one Terraform JSON per top-level stack) and with the stock
 * CloudFormation backend (the reference: export names and output logical ids). It prints OK/ERROR plus static checks:
 * the producer outputs, each consumer's terraform_remote_state config and the expressions that read it, the `imports`
 * and `dependencies` of the Terraform manifest, and whether the export names and output ids equal stock aws-cdk's.
 * `validate-crossstack.sh` runs terraform/tofu validate on every stack directory of every case.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { Fn, CfnOutput, CfnParameter, NestedStack } from 'aws-cdk-lib';
import { S3Backend, HttpBackend, LocalBackend } from 'cdktn';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);
fs.mkdirSync(outRoot, { recursive: true });

const CTX = { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' } };
const IMPORT_VALUES = '@cdktn/bridge:importValues';
const ENV = { account: '111111111111', region: 'us-east-1' };

interface Opts { context?: any; backend?: any; region?: string | null }
type Build = (app: cdk.App) => void;

/** the stock CFN assembly: per stack, its outputs (logical id → export name) and its imports */
function stockOf(outdir: string): Record<string, { outputs: Record<string, string | null>; imports: string[] }> {
  const m = JSON.parse(fs.readFileSync(path.join(outdir, 'manifest.json'), 'utf8'));
  const out: any = {};
  for (const [id, a] of Object.entries<any>(m.artifacts)) {
    if (a.type !== 'aws:cloudformation:stack') { continue; }
    const t = JSON.parse(fs.readFileSync(path.join(outdir, a.properties.templateFile), 'utf8'));
    const text = JSON.stringify(t);
    out[id] = {
      outputs: Object.fromEntries(Object.entries<any>(t.Outputs ?? {}).filter(([k]) => k !== 'BootstrapVersion').map(([k, o]) => [k, o.Export?.Name ?? null])),
      imports: [...text.matchAll(/"Fn::ImportValue":"([^"]+)"/g)].map(x => x[1]),
    };
  }
  return out;
}

function run(name: string, build: Build, check: (r: any) => any = () => ({}), opts: Opts = {}) {
  const outdir = path.join(outRoot, name);
  const cfnOut = path.join(outRoot, `${name}.cfn`);
  fs.rmSync(outdir, { recursive: true, force: true });
  fs.rmSync(cfnOut, { recursive: true, force: true });
  let stock: any;
  try {
    const capp = new cdk.App({ outdir: cfnOut, context: { ...CTX, ...opts.context } });
    build(capp);
    capp.synth();
    stock = stockOf(cfnOut);
  } catch (e: any) { stock = { error: String(e.message).split('\n')[0].slice(0, 200) }; }
  try {
    const backendOpts = { ...(opts.region === null ? {} : { region: opts.region ?? 'us-east-1' }), ...(opts.backend ? { backend: opts.backend } : {}) };
    const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend(backendOpts), context: { ...CTX, ...opts.context } });
    build(app);
    app.synth();
    const tfDir = path.join(outdir, 'terraform');
    const manifest = JSON.parse(fs.readFileSync(path.join(tfDir, 'manifest.json'), 'utf8'));
    const stacks: any = {};
    for (const [id, s] of Object.entries<any>(manifest.stacks)) {
      const tf = JSON.parse(fs.readFileSync(path.join(tfDir, s.synthesizedStackPath), 'utf8'));
      const cdkStack = app.node.findAll().find(c => cdk.Stack.isStack(c) && !(c as cdk.Stack).nested && (c as cdk.Stack).artifactId === id) as cdk.Stack;
      const rep = bridge.reportFor(cdkStack);
      stacks[id] = {
        outputs: Object.fromEntries(Object.entries<any>(tf.output ?? {}).map(([k, o]) => [k, { value: o.value, ...(o.sensitive ? { sensitive: true } : {}) }])),
        remoteState: tf.data?.terraform_remote_state,
        dependencies: s.dependencies, imports: s.imports,
        ...(rep.exports ? { exports: rep.exports } : {}),
        ...(rep.importValues ? { importValues: rep.importValues } : {}),
        ...(rep.warnings.length ? { warnings: rep.warnings } : {}),
        tf,
      };
    }
    // stock equivalence: every producer output named and exported as stock aws-cdk does, every import of an export
    const stockCheck = stock.error ? `no CFN reference (${stock.error})` : Object.entries<any>(stacks).every(([id, s]) => {
      const st = stock[id];
      if (!st) { return false; }
      const exported = Object.entries<any>(st.outputs).filter(([, n]) => n !== null);
      return exported.every(([lid, n]) => s.exports?.[n]?.output === lid || Object.keys(s.outputs).some(k => k.endsWith(`_${lid}`)));
    }) ? 'export names and output ids = stock' : 'DIFFERS from stock';
    const summary = Object.fromEntries(Object.entries<any>(stacks).map(([id, s]) => [id, Object.fromEntries(Object.entries(s).filter(([k, v]) => k !== 'tf' && v !== undefined && !(Array.isArray(v) && !v.length)))]));
    console.log(name, 'OK', JSON.stringify({ stock: stockCheck, stacks: summary, ...check({ stacks, stock }) }));
  } catch (e: any) { console.log(name, 'ERROR', String(e.message).split('\n')[0].slice(0, 500), JSON.stringify({ stockCfn: stock.error ? `ERROR ${stock.error}` : 'OK' })); }
}

/** the Terraform value of the first resource of a type in a stack's module */
const first = (r: any, stack: string, type: string) => Object.values<any>(r.stacks[stack].tf.resource?.[type] ?? {})[0];

// 1. strong reference: an attribute of the producer used in the consumer (aws-cdk's automatic ExportsOutput... export)
run('strong-reference', app => {
  const p = new cdk.Stack(app, 'Producer', { env: ENV });
  const bucket = new s3.CfnBucket(p, 'Bucket');
  const c = new cdk.Stack(app, 'Consumer', { env: ENV });
  new sqs.CfnQueue(c, 'Queue', { queueName: Fn.join('-', [bucket.ref, 'q']) });
  new sns.CfnTopic(c, 'Topic', { displayName: bucket.attrArn });
}, r => ({ queueName: first(r, 'Consumer', 'awscc_sqs_queue').queue_name, topic: first(r, 'Consumer', 'awscc_sns_topic').display_name }));

// 2. a user's CfnOutput with exportName, imported by a literal Fn.importValue (aws-cdk records no stack dependency)
run('export-name', app => {
  const p = new cdk.Stack(app, 'Producer', { env: ENV });
  const topic = new sns.CfnTopic(p, 'Topic');
  new CfnOutput(p, 'TopicArn', { value: topic.ref, exportName: 'shared-topic-arn', description: 'the shared topic' });
  new CfnOutput(p, 'Plain', { value: topic.attrTopicName }); // no export: unchanged
  const c = new cdk.Stack(app, 'Consumer', { env: ENV });
  new sqs.CfnQueue(c, 'Queue', { queueName: Fn.select(5, Fn.split(':', Fn.importValue('shared-topic-arn'))) });
}, r => ({ queueName: first(r, 'Consumer', 'awscc_sqs_queue').queue_name }));

// 3. list values: an automatic list reference (exported joined with "||", imported split) and exportStringListValue with a name
run('list-export', app => {
  const p = new cdk.Stack(app, 'Producer', { env: ENV });
  const vpc = new ec2.CfnVPC(p, 'Vpc', { cidrBlock: '10.0.0.0/16' });
  p.exportStringListValue(vpc.attrCidrBlockAssociations, { name: 'vpc-cidr-assocs' });
  const c = new cdk.Stack(app, 'Consumer', { env: ENV });
  new sqs.CfnQueue(c, 'Auto', { queueName: Fn.select(0, vpc.attrCidrBlockAssociations) });
  new sqs.CfnQueue(c, 'Named', { queueName: Fn.join('+', Fn.split('||', Fn.importValue('vpc-cidr-assocs'))) });
  c.addStackDependency(p);
}, r => ({ auto: r.stacks.Consumer.tf.resource.awscc_sqs_queue.Auto.queue_name, named: r.stacks.Consumer.tf.resource.awscc_sqs_queue.Named.queue_name }));

// 4. two consumers of one producer value: one output, one remote state per consumer
run('two-consumers', app => {
  const p = new cdk.Stack(app, 'Producer', { env: ENV });
  const bucket = new s3.CfnBucket(p, 'Bucket');
  const a = new cdk.Stack(app, 'ConsumerA', { env: ENV });
  new sqs.CfnQueue(a, 'Queue', { queueName: bucket.ref });
  const b = new cdk.Stack(app, 'ConsumerB', { env: ENV });
  new sns.CfnTopic(b, 'Topic', { displayName: bucket.ref });
});

// 5. a chain A -> B -> C: B reads A and exports its own value to C; C reads B only
run('chain', app => {
  const a = new cdk.Stack(app, 'A', { env: ENV });
  const bucket = new s3.CfnBucket(a, 'Bucket');
  const b = new cdk.Stack(app, 'B', { env: ENV });
  const q = new sqs.CfnQueue(b, 'Queue', { queueName: Fn.join('-', [bucket.ref, 'b']) });
  const c = new cdk.Stack(app, 'C', { env: ENV });
  new sns.CfnTopic(c, 'Topic', { displayName: q.attrQueueName });
});

// 6. a nested stack inside the producer: its value is teleported to the producer's root (GetAtt Outputs.X) and exported;
// a user export inside the nested stack is an output of the producer's root module
run('nested-in-producer', app => {
  const p = new cdk.Stack(app, 'Producer', { env: ENV });
  const n = new NestedStack(p, 'Inner');
  const q = new sqs.CfnQueue(n, 'Queue');
  new CfnOutput(n, 'InnerExport', { value: q.attrQueueName, exportName: 'inner-queue-name' });
  const c = new cdk.Stack(app, 'Consumer', { env: ENV });
  new sns.CfnTopic(c, 'Topic', { displayName: q.attrArn });
  new sns.CfnTopic(c, 'Named', { displayName: Fn.importValue('inner-queue-name') });
  c.addStackDependency(p);
}, r => ({ topics: r.stacks.Consumer.tf.resource.awscc_sns_topic }));

// 7. a nested stack inside the consumer: the import sits in the nested template; the read is in the consumer's module
run('nested-in-consumer', app => {
  const p = new cdk.Stack(app, 'Producer', { env: ENV });
  const bucket = new s3.CfnBucket(p, 'Bucket');
  const c = new cdk.Stack(app, 'Consumer', { env: ENV });
  const n = new NestedStack(c, 'Inner');
  new sqs.CfnQueue(n, 'Queue', { queueName: bucket.ref });
}, r => ({ queues: r.stacks.Consumer.tf.resource.awscc_sqs_queue }));

// 8. an export no stack of the app makes (another CloudFormation stack's): a loud error, or the context value
const external = (app: cdk.App) => {
  const c = new cdk.Stack(app, 'Consumer', { env: ENV });
  new sqs.CfnQueue(c, 'Queue', { queueName: Fn.importValue('legacy-vpc-id') });
};
run('external-import', external);
run('external-import-context', external, r => ({ queueName: first(r, 'Consumer', 'awscc_sqs_queue').queue_name }), { context: { [IMPORT_VALUES]: { 'legacy-vpc-id': 'vpc-0123' } } });

// 9. backends: S3 (the remote state copies the producer's bucket/key), an unsupported one (http) is a loud error
const backends = (app: cdk.App) => {
  const p = new cdk.Stack(app, 'Producer', { env: ENV });
  const bucket = new s3.CfnBucket(p, 'Bucket');
  const c = new cdk.Stack(app, 'Consumer', { env: ENV });
  new sqs.CfnQueue(c, 'Queue', { queueName: bucket.ref });
};
run('backend-s3', backends, r => ({ backend: r.stacks.Producer.tf.terraform.backend }), {
  backend: (tf: any, stack: cdk.Stack) => new S3Backend(tf, { bucket: 'tf-state-bucket', key: `stacks/${stack.stackName}.tfstate`, region: 'us-east-1' }),
});
run('backend-unsupported', backends, () => ({}), {
  backend: (tf: any) => new HttpBackend(tf, { address: 'https://state.example.com/x' }),
});
// a local backend with a path of the user's: relative paths rebased from the producer's directory, absolute kept
run('backend-local-paths', backends, () => ({}), {
  backend: (tf: any, stack: cdk.Stack) => new LocalBackend(tf, stack.stackName === 'Producer' ? { path: 'state/prod.tfstate', workspaceDir: 'ws' } : { path: '/var/tf/consumer.tfstate' }),
});

// 10. weak references (Fn::GetStackOutput), with aws-cdk's defaultCrossStackReferences "weak"
run('weak-reference', app => {
  const p = new cdk.Stack(app, 'Producer', { env: ENV });
  const bucket = new s3.CfnBucket(p, 'Bucket');
  const vpc = new ec2.CfnVPC(p, 'Vpc', { cidrBlock: '10.0.0.0/16' });
  const c = new cdk.Stack(app, 'Consumer', { env: ENV });
  new sqs.CfnQueue(c, 'Queue', { queueName: bucket.ref });
  new sqs.CfnQueue(c, 'List', { queueName: Fn.select(0, vpc.attrCidrBlockAssociations) });
}, r => ({ queues: r.stacks.Consumer.tf.resource.awscc_sqs_queue }), { context: { '@aws-cdk/core:defaultCrossStackReferences': 'weak' } });

// 11. a value that refers to a NoEcho parameter: a sensitive output, read through sensitive() in the consumer
run('sensitive', app => {
  const p = new cdk.Stack(app, 'Producer', { env: ENV });
  const secret = new CfnParameter(p, 'Secret', { noEcho: true, default: 'x' });
  p.exportValue(secret.valueAsString, { name: 'the-secret' });
  new sns.CfnTopic(p, 'Topic'); // a template needs a resource (stock validation)
  const c = new cdk.Stack(app, 'Consumer', { env: ENV });
  new sqs.CfnQueue(c, 'Queue', { queueName: Fn.importValue('the-secret') });
  c.addStackDependency(p);
}, r => ({ queueName: first(r, 'Consumer', 'awscc_sqs_queue').queue_name }));

// 12. Stage boundary: a reference across Stages is an aws-cdk error (stock too)
run('stage-boundary', app => {
  const s1 = new cdk.Stage(app, 'One', { env: ENV });
  const p = new cdk.Stack(s1, 'Producer');
  const bucket = new s3.CfnBucket(p, 'Bucket');
  const s2 = new cdk.Stage(app, 'Two', { env: ENV });
  const c = new cdk.Stack(s2, 'Consumer');
  new sqs.CfnQueue(c, 'Queue', { queueName: bucket.ref });
});

// 13. cross-region, strong (default): aws-cdk 2.275 writes its SSM export writer/reader custom resources with or without
// crossRegionReferences; unchanged by this work (cfncompat_custom_resource, no remote state, no Export)
const crossRegion = (flag: boolean) => (app: cdk.App) => {
  const p = new cdk.Stack(app, 'Producer', { env: { account: ENV.account, region: 'us-west-2' }, crossRegionReferences: flag });
  const bucket = new s3.CfnBucket(p, 'Bucket');
  const c = new cdk.Stack(app, 'Consumer', { env: ENV, crossRegionReferences: flag });
  new sqs.CfnQueue(c, 'Queue', { queueName: bucket.ref });
};
const customResources = (r: any) => ({
  customResources: Object.fromEntries(Object.entries<any>(r.stacks).map(([id, s]) => [id, Object.values<any>(s.tf.resource?.cfncompat_custom_resource ?? {}).map(x => x.resource_type)])),
});
run('cross-region', crossRegion(false), customResources, { region: null });
run('cross-region-flag', crossRegion(true), customResources, { region: null });
// cross-region, weak: Fn::GetStackOutput with a Region; read from the producer's state like any weak reference (a warning)
run('cross-region-weak', crossRegion(false), r => ({ queueName: first(r, 'Consumer', 'awscc_sqs_queue').queue_name }),
  { region: null, context: { '@aws-cdk/core:defaultCrossStackReferences': 'weak' } });
// cross-account: aws-cdk asks the consumer's synthesizer for a CloudFormation execution role; the bridge refuses clearly
run('cross-account', app => {
  const p = new cdk.Stack(app, 'Producer', { env: { account: '222222222222', region: 'us-east-1' } });
  const bucket = new s3.CfnBucket(p, 'Bucket');
  const c = new cdk.Stack(app, 'Consumer', { env: ENV });
  new sqs.CfnQueue(c, 'Queue', { queueName: bucket.ref });
}, () => ({}), { context: { '@aws-cdk/core:defaultCrossStackReferences': 'weak' } });
