/**
 * Retain probes (synthesizer option retainPolicy). Usage: tsx probes-retain.ts <src|copy-of-src> <outdir>
 * Each case synthesizes a small app with the bridge and prints OK/ERROR plus the lifecycle of every resource that has
 * one, the policy losses (root and nested), cdktn's lifecycle destroy warnings and the required_version of both
 * settings files. The `kinds` cases run once per policy value; the `targets-*` cases vary targetVersions under the
 * default (forget): core rejects lifecycle destroy = false below terraform 1.16.3 / OpenTofu 1.12.4.
 * `validate-retain.sh` runs terraform/tofu validate on every case, with its settings files.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);
fs.mkdirSync(outRoot, { recursive: true });

const PROBE_TARGETS = { terraform: '>=1.8.0', opentofu: '>=1.7.0' };
const POLICY = /Policy|lifecycle\.destroy|lifecycle destroy/;

function run(name: string, build: (s: cdk.Stack) => void, opts: { retainPolicy?: string; targets?: any } = {}) {
  const outdir = path.join(outRoot, name);
  fs.rmSync(outdir, { recursive: true, force: true });
  const context = opts.targets === null ? {} : { targetVersions: opts.targets ?? PROBE_TARGETS };
  try {
    const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1', retainPolicy: opts.retainPolicy }), context });
    const s = new cdk.Stack(app, 'P');
    build(s);
    app.synth();
    const dir = path.join(outdir, 'terraform', 'stacks', 'P');
    const tf = JSON.parse(fs.readFileSync(path.join(dir, 'cdk.tf.json'), 'utf8'));
    const lifecycles: Record<string, any> = {};
    for (const [t, rs] of Object.entries<any>(tf.resource ?? {})) {
      for (const [n, r] of Object.entries<any>(rs)) { if (r.lifecycle) { lifecycles[`${t}.${n}`] = r.lifecycle; } }
    }
    const settings = (f: string) => { const p = path.join(dir, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')).terraform?.required_version ?? '(none)' : '(no file)'; };
    const nested = s.node.findAll().filter(c => cdk.NestedStack.isNestedStack(c));
    console.log(name, 'OK', JSON.stringify({
      lifecycles,
      losses: [s, ...nested].flatMap(x => bridge.reportFor(x).losses.filter((l: string) => POLICY.test(l))),
      warnings: bridge.reportFor(s).warnings.filter((w: string) => POLICY.test(w)),
      cdktnWarnings: (JSON.parse(fs.readFileSync(path.join(outdir, 'terraform', 'manifest.json'), 'utf8')).stacks.P.annotations ?? [])
        .filter((a: any) => a.level === '@cdktf/warn' && POLICY.test(a.message)).map((a: any) => a.message),
      requiredVersion: { 'settings.tf.json': settings('settings.tf.json'), 'settings.tofu.json': settings('settings.tofu.json') },
    }));
  } catch (e: any) { console.log(name, 'ERROR', String(e.message).split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('Validation failed') && !l.startsWith('If you wish')).join(' | ').slice(0, 1200)); }
}

/** a bucket and a table (L2 defaults: RETAIN), a custom resource, RETAIN_ON_UPDATE_OR_DELETE, Snapshot (supported and not),
 * Retain on one policy only, a decomposed resource (AWS::IAM::Policy) and a nested stack whose CfnStack is retained */
function kinds(s: cdk.Stack) {
  new s3.Bucket(s, 'Bucket');
  new dynamodb.Table(s, 'Table', { partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING } });
  new cdk.CustomResource(s, 'Custom', { serviceToken: 'arn:aws:lambda:us-east-1:111111111111:function:handler', removalPolicy: cdk.RemovalPolicy.RETAIN });
  new sqs.Queue(s, 'OnUpdateOrDelete', { removalPolicy: cdk.RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE });
  new ec2.CfnVolume(s, 'Volume', { availabilityZone: 'us-east-1a', size: 1 }).applyRemovalPolicy(cdk.RemovalPolicy.SNAPSHOT);
  new sns.CfnTopic(s, 'SnapshotTopic').cfnOptions.deletionPolicy = cdk.CfnDeletionPolicy.SNAPSHOT;
  new sqs.CfnQueue(s, 'DeleteRetainOnly').cfnOptions.deletionPolicy = cdk.CfnDeletionPolicy.RETAIN;
  new sqs.CfnQueue(s, 'ReplaceRetainOnly').cfnOptions.updateReplacePolicy = cdk.CfnDeletionPolicy.RETAIN;
  const role = new iam.Role(s, 'Role', { assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com') });
  const policy = new iam.Policy(s, 'Policy', { statements: [new iam.PolicyStatement({ actions: ['sqs:SendMessage'], resources: ['*'] })] });
  policy.attachToRole(role);
  (policy.node.defaultChild as cdk.CfnResource).applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
  const n = new cdk.NestedStack(s, 'Child');
  new sqs.CfnQueue(n, 'Inner');
  n.nestedStackResource!.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN, { applyToUpdateReplacePolicy: false });
}
// forget without declared targets: the bridge declares FORGET_TARGETS (terraform >=1.16.3, OpenTofu >=1.12.4)
for (const policy of ['forget', 'record', 'prevent_destroy']) { run(`kinds-${policy}`, kinds, { retainPolicy: policy, targets: policy === 'forget' ? null : undefined }); }
run('kinds-default', kinds, { targets: null });

// lifecycle destroy = false against the declared targetVersions: kept as declared, checked by cdktn
const bucket = (s: cdk.Stack) => { new s3.Bucket(s, 'Bucket'); };
run('targets-probe-default', bucket);
run('targets-both-1.8', bucket, { targets: { terraform: '>=1.8.0', opentofu: '>=1.8.0' } });
run('targets-upper-bound', bucket, { targets: { terraform: '>=1.8.0 <2.0.0', opentofu: '>=1.8.0' } });
run('targets-above-floor', bucket, { targets: { terraform: '>=1.16.3', opentofu: '>=1.12.4' } });
// first releases with the argument, before its replacement fixes: rejected by core
run('targets-terraform-1.16.0', bucket, { targets: { terraform: '>=1.16.0', opentofu: '>=1.12.4' } });
run('targets-tofu-1.12.0', bucket, { targets: { terraform: '>=1.16.3', opentofu: '>=1.12.0' } });
run('targets-tofu-only', bucket, { targets: { opentofu: '>=1.8.0' } });
run('targets-terraform-only', bucket, { targets: { terraform: '>=1.8.0' } });
run('targets-undeclared', bucket, { targets: null });
run('targets-record', bucket, { retainPolicy: 'record' });
run('targets-no-retain', s => { new s3.Bucket(s, 'Bucket', { removalPolicy: cdk.RemovalPolicy.DESTROY }); });
// the default targets apply to every stack under forget, retained resources or not (set when the stack is constructed)
run('targets-undeclared-no-retain', s => { new s3.Bucket(s, 'Bucket', { removalPolicy: cdk.RemovalPolicy.DESTROY }); }, { targets: null });
run('targets-undeclared-record', bucket, { retainPolicy: 'record', targets: null });
