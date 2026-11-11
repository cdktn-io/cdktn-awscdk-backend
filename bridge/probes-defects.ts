/**
 * Round-1 defect probes (coverage-harness bridge defects). Usage: tsx probes-defects.ts <src|copy-of-src> <outdir>
 * Each case builds a tiny app, synthesizes it and prints OK/ERROR plus what it checks. Same cases on either bridge.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct, IConstruct } from 'constructs';
import { DataResource } from 'cdktn';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);

const BRIDGE_IDS = /(^|\/)(Cc[A-Za-z]*|Tf|Pseudo|Azs\d+)$/;
/** constructs that are not the user's: the hosted TerraformStack and everything the bridge put under the L1s */
const foreign = (s: cdk.Stack) => s.node.findAll().filter(c => c !== s && (c.constructor.name === 'TerraformStack' || BRIDGE_IDS.test(c.node.path))).map(c => c.node.path);
const treeIds = (outdir: string): string[] => {
  const ids: string[] = [];
  const walk = (n: any, p: string) => { for (const [k, v] of Object.entries<any>(n.children ?? {})) { ids.push(`${p}/${k}`); walk(v, `${p}/${k}`); } };
  walk(JSON.parse(fs.readFileSync(path.join(outdir, 'tree.json'), 'utf8')).tree, '');
  return ids;
};

function run(name: string, f: (s: cdk.Stack, app: cdk.App) => any, show: (outdir: string, r: any, s: cdk.Stack) => any, stackId = 'P') {
  const outdir = path.join(outRoot, name);
  fs.rmSync(outdir, { recursive: true, force: true });
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1' }), context: { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' } } });
  try {
    const s = new cdk.Stack(app, stackId);
    const r = f(s, app);
    app.synth();
    console.log(name, 'OK', JSON.stringify(show(outdir, r, s)));
  } catch (e: any) { console.log(name, 'ERROR', String(e.message).split('\n')[0].slice(0, 260)); }
}
const tfOf = (outdir: string) => {
  const dir = path.join(outdir, 'terraform', 'stacks');
  return Object.fromEntries(fs.readdirSync(dir).map(d => [d, JSON.parse(fs.readFileSync(path.join(dir, d, 'cdk.tf.json'), 'utf8'))]));
};
const cfn = (c: any) => c.node.defaultChild as cdk.CfnResource;

// 1. setContext on the Stack after construction (68 harness apps)
run('set-context', s => { s.node.setContext('my:key', 'v'); new sqs.Queue(s, 'Q'); return s.node.tryGetContext('my:key'); },
  (o, r) => ({ context: r, stacks: Object.keys(tfOf(o)) }));
// 1b. the user's view of the tree: children / findAll during construction, aspects, tree.json after synth
run('user-tree', (s, app) => {
  new sqs.Queue(s, 'Q');
  const visited: string[] = [];
  cdk.Aspects.of(app).add({ visit: (n: IConstruct) => { visited.push(n.node.path); } });
  return { children: s.node.children.map(c => c.node.id), foreignAtConstruction: foreign(s), visited };
}, (o, r, s) => ({
  children: r.children, foreignAtConstruction: r.foreignAtConstruction,
  aspectsVisitedBridge: r.visited.filter((p: string) => BRIDGE_IDS.test(p) || p === 'P/P'),
  treeJsonBridge: treeIds(o).filter(p => BRIDGE_IDS.test(p) || p === '/P/P'),
  foreignAfterSynth: foreign(s),
}));
// 1c. an explicit handle taken during construction still works (native cdktn element + both token directions)
run('early-native', s => {
  const q = new sqs.Queue(s, 'Q');
  const seed = new DataResource(bridge.terraformStackFor(s), 'Seed', { input: { n: 'x' } });
  new sqs.Queue(s, 'Q2', { queueName: bridge.toCdk.string(seed.getStringAttribute('output.n')) });
  new DataResource(bridge.terraformStackFor(s), 'UsesArn', { input: { arn: q.queueArn } });
  return null;
}, o => { const t = tfOf(o).P; return { q2: Object.values<any>(t.resource.awscc_sqs_queue).map(x => x.queue_name).filter(Boolean), usesArn: t.resource.terraform_data.P_UsesArn_7E6B8D1C?.input ?? Object.values<any>(t.resource.terraform_data).map(x => x.input) }; });

// 2. the hosted stack id = artifactId collides with an app construct id (7 harness apps)
run('id-collision', s => { new sqs.Queue(s, 'P'); new sqs.Queue(s, 'Q'); }, o => Object.fromEntries(Object.entries<any>(tfOf(o)).map(([k, t]) => [k, Object.keys(t.resource.awscc_sqs_queue)])));

// 3. a CloudFormation logical id starting with a digit (core/integ.logical-id): resource, parameter, output,
//    decomposed policy, DependsOn and references must all use one valid name
run('digit-lid', s => {
  const q = new sqs.Queue(s, 'Q'); cfn(q).overrideLogicalId('01234test');
  const p = new cdk.CfnParameter(s, 'Param', { default: 'n' }); p.overrideLogicalId('9Param');
  const q2 = new sqs.Queue(s, 'Q2', { queueName: cdk.Fn.join('-', [q.queueName, p.valueAsString]) });
  q2.node.addDependency(q);
  const role = new iam.Role(s, 'R', { assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com') });
  cfn(role).overrideLogicalId('5Role');
  const pol = new iam.Policy(s, 'Pol', { statements: [new iam.PolicyStatement({ actions: ['sqs:*'], resources: [q.queueArn] })] });
  pol.attachToRole(role); cfn(pol).overrideLogicalId('7Pol');
  new cdk.CfnOutput(s, 'Out', { value: q.queueArn }).overrideLogicalId('1Out');
}, o => {
  const t = tfOf(o).P;
  return { queues: Object.keys(t.resource.awscc_sqs_queue), policies: Object.keys(t.resource.awscc_iam_role_policy), roles: Object.keys(t.resource.awscc_iam_role), vars: Object.keys(t.variable ?? {}), outputs: Object.keys(t.output ?? {}), q2: Object.values<any>(t.resource.awscc_sqs_queue).map(x => [x.queue_name, x.depends_on]).filter(x => x[0]) };
});

// 4. a construct under the Stack with a non-idempotent validation, as integ-tests' IntegTestCase (4 harness apps)
run('validate-once', s => {
  new sqs.Queue(s, 'Q');
  const c = new Construct(s, 'Case');
  const calls = { n: 0 };
  c.node.addValidation({ validate: () => { calls.n++; cdk.attachCustomSynthesis(c, { onSynthesize: () => undefined }); return []; } });
  return calls;
}, (_o, calls) => ({ validations: calls.n }));

// 5b. Aws.NO_VALUE (= Fn.ref('AWS::NoValue'), the string-addressed Ref; iam/integ.customize-role): CFN drops the property
run('no-value-ref', s => { new sqs.Queue(s, 'Q', { queueName: cdk.Fn.ref('AWS::NoValue') }); },
  o => Object.values<any>(tfOf(o).P.resource.awscc_sqs_queue)[0]);

// 5. Stack.toJsonString(undefined) (CodePipeline LambdaInvokeAction without userParameters): CFN omits the property
run('json-undefined', s => {
  new cdk.CfnResource(s, 'R', { type: 'AWS::SQS::Queue', properties: { QueueName: 'x', RedrivePolicy: s.toJsonString(undefined) } });
}, o => Object.values<any>(tfOf(o).P.resource.awscc_sqs_queue)[0]);
