/**
 * Conditions / Mappings probes. Usage: tsx probes-conditions.ts <src|copy-of-src> <outdir>
 * Each case builds a tiny app and prints OK/ERROR plus static checks. Deploy-time renderings go to <outdir>/cases.json
 * with the CloudFormation-expected value per input assignment; eval-conditions.sh evaluates them in both consoles.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kinesis from 'aws-cdk-lib/aws-kinesis';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Fn, Aws, CfnCondition, CfnParameter, CfnMapping, CfnOutput, CfnRule, CustomResource } from 'aws-cdk-lib';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);
fs.mkdirSync(outRoot, { recursive: true });

type Assign = { vars: Record<string, string>; expect: any };
const cases: Array<{ name: string; expr: string; tf: any; assigns: Assign[] }> = [];

function run(name: string, build: (s: cdk.Stack) => void, check: (tf: any, s: cdk.Stack) => any, opts: { env?: cdk.Environment; context?: any } = {}) {
  const outdir = path.join(outRoot, name);
  fs.rmSync(outdir, { recursive: true, force: true });
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1' }), context: { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' }, ...opts.context } });
  try {
    const s = new cdk.Stack(app, 'P', { env: opts.env });
    build(s);
    app.synth();
    const dir = path.join(outdir, 'terraform', 'stacks');
    const tf = JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0], 'cdk.tf.json'), 'utf8'));
    console.log(name, 'OK', JSON.stringify(check(tf, s)));
  } catch (e: any) { console.log(name, 'ERROR', String(e.message).split('\n')[0].slice(0, 400)); }
}
const res = (tf: any, type: string) => Object.values<any>(tf.resource?.[type] ?? {});
const evalCase = (name: string, tf: any, expr: any, assigns: Assign[]) => { cases.push({ name, expr, tf, assigns }); return expr; };
const env = (s: cdk.Stack) => new CfnParameter(s, 'Env', { default: 'dev' });
const isProd = (s: cdk.Stack, p: CfnParameter) => new CfnCondition(s, 'IsProd', { expression: Fn.conditionEquals(p.valueAsString, 'prod') });
const PROD = { Env: 'prod' }, DEV = { Env: 'dev' };

// 1. synth-time true / false: literal inputs, and a concrete-env region
run('synth-true-false', s => {
  const t = new CfnCondition(s, 'T', { expression: Fn.conditionEquals('a', 'a') });
  const f = new CfnCondition(s, 'F', { expression: Fn.conditionEquals(2, 3) });
  const q1 = new sqs.CfnQueue(s, 'Kept', { delaySeconds: Fn.conditionIf(t.logicalId, 5, 9) as any });
  q1.cfnOptions.condition = t;
  const q2 = new sqs.CfnQueue(s, 'Dropped', {});
  q2.cfnOptions.condition = f;
  new sqs.CfnQueue(s, 'Props', {
    queueName: Fn.conditionIf(f.logicalId, 'never', Aws.NO_VALUE) as any, // NoValue branch: property removed
    tags: [{ key: 'a', value: '1' }, Fn.conditionIf(f.logicalId, { Key: 'b', Value: '2' }, Aws.NO_VALUE) as any], // element removed
  });
  new CfnOutput(s, 'OutKept', { value: 'k', condition: t });
  new CfnOutput(s, 'OutDropped', { value: q2.attrArn, condition: f }); // references the dropped queue: never evaluated
}, tf => ({ queues: Object.keys(tf.resource.awscc_sqs_queue), kept: tf.resource.awscc_sqs_queue.Kept.delay_seconds, props: tf.resource.awscc_sqs_queue.Props, outputs: Object.keys(tf.output ?? {}), locals: tf.locals ?? null }));
run('synth-concrete-region', s => {
  const c = new CfnCondition(s, 'InUsEast1', { expression: Fn.conditionEquals(Aws.REGION, 'us-east-1') });
  const cn = new CfnCondition(s, 'IsChina', { expression: Fn.conditionEquals(Aws.PARTITION, 'aws-cn') });
  new sqs.CfnQueue(s, 'Q', { delaySeconds: Fn.conditionIf(c.logicalId, 1, 2) as any, maximumMessageSize: Fn.conditionIf(cn.logicalId, 2048, 4096) as any });
}, tf => ({ q: tf.resource.awscc_sqs_queue.Q, locals: tf.locals ?? null }), { env: { region: 'us-east-1', account: '000000000000' } });

// 2. deploy-time scalar (parameter): number and string branches
run('deploy-scalar', s => {
  const c = isProd(s, env(s));
  new sqs.CfnQueue(s, 'Q', { visibilityTimeout: Fn.conditionIf(c.logicalId, 300, 30) as any, queueName: Fn.conditionIf(c.logicalId, 'prod-q', Aws.NO_VALUE) as any });
}, tf => {
  const q = tf.resource.awscc_sqs_queue.Q;
  return { local: tf.locals, variable: Object.keys(tf.variable),
    vt: evalCase('scalar-number', tf, q.visibility_timeout, [{ vars: PROD, expect: 300 }, { vars: DEV, expect: 30 }]),
    name: evalCase('scalar-novalue', tf, q.queue_name, [{ vars: PROD, expect: 'prod-q' }, { vars: DEV, expect: null }]) };
});

// 3. deploy-time object (the kinesis L2 in an env-agnostic stack: region condition, NoValue vs struct)
run('deploy-object', s => { new kinesis.Stream(s, 'S'); }, tf => {
  const st = res(tf, 'awscc_kinesis_stream')[0];
  return { local: tf.locals, enc: evalCase('object-novalue', tf, st.stream_encryption, [
    { vars: { region: 'us-east-1' }, expect: { encryption_type: 'KMS', key_id: 'alias/aws/kinesis' } },
    { vars: { region: 'cn-north-1' }, expect: null }]) };
});

// 4. list element NoValue: scalar list (managed policy ARNs, partition), list of structs (tags), map member (env vars)
run('deploy-list-element', s => {
  const aws = new CfnCondition(s, 'IsAws', { expression: Fn.conditionEquals(Aws.PARTITION, 'aws') });
  const c = isProd(s, env(s));
  new iam.CfnRole(s, 'R', {
    assumeRolePolicyDocument: { Statement: [{ Action: 'sts:AssumeRole', Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' } }], Version: '2012-10-17' },
    managedPolicyArns: ['arn:aws:iam::aws:policy/A', Fn.conditionIf(aws.logicalId, Fn.join('', ['arn:', Aws.PARTITION, ':iam::aws:policy/B']), Aws.NO_VALUE).toString()],
  });
  new sqs.CfnQueue(s, 'Q', { tags: [{ key: 'a', value: '1' }, Fn.conditionIf(c.logicalId, { Key: 'env', Value: Fn.ref('Env') }, Aws.NO_VALUE) as any] });
  new lambda.CfnFunction(s, 'F', {
    role: 'arn:aws:iam::000000000000:role/x', code: { zipFile: 'x' }, handler: 'index.handler', runtime: 'nodejs22.x',
    environment: { variables: { A: 'x', B: Fn.conditionIf(c.logicalId, 'y', Aws.NO_VALUE) as any } },
  });
}, tf => {
  const role = res(tf, 'awscc_iam_role')[0], q = tf.resource.awscc_sqs_queue.Q, f = res(tf, 'awscc_lambda_function')[0];
  return {
    arns: evalCase('list-scalar-element', tf, role.managed_policy_arns, [
      { vars: { partition: 'aws' }, expect: ['arn:aws:iam::aws:policy/A', 'arn:aws:iam::aws:policy/B'] },
      { vars: { partition: 'aws-cn' }, expect: ['arn:aws:iam::aws:policy/A'] }]),
    tags: evalCase('list-struct-element', tf, q.tags, [
      { vars: PROD, expect: [{ key: 'a', value: '1' }, { key: 'env', value: 'prod' }] },
      { vars: DEV, expect: [{ key: 'a', value: '1' }] }]),
    envVars: evalCase('map-member', tf, f.environment, [
      { vars: PROD, expect: { variables: { A: 'x', B: 'y' } } },
      { vars: DEV, expect: { variables: { A: 'x' } } }]),
  };
});

// 5. nested And / Or / Not with partial folding
run('nested-and-or-not', s => {
  const p = env(s);
  const c1 = isProd(s, p);
  const c2 = new CfnCondition(s, 'NotProd', { expression: Fn.conditionNot(c1) });
  const c3 = new CfnCondition(s, 'ProdInUsEast1', { expression: Fn.conditionAnd(c1, Fn.conditionEquals(Aws.REGION, 'us-east-1')) });
  const c4 = new CfnCondition(s, 'NotProdOrNever', { expression: Fn.conditionOr(c2, Fn.conditionEquals('a', 'b')) }); // Or(x, false)
  const c5 = new CfnCondition(s, 'ProdAndNever', { expression: Fn.conditionAnd(c1, Fn.conditionEquals('a', 'b')) }); // false at synth
  const q = new sqs.CfnQueue(s, 'Gated', {});
  q.cfnOptions.condition = c5; // decided at synth although IsProd is deploy-time
  new CfnOutput(s, 'O3', { value: Fn.conditionIf(c3.logicalId, 'yes', 'no').toString() });
  new CfnOutput(s, 'O4', { value: Fn.conditionIf(c4.logicalId, 'notprod', 'prod').toString() });
}, tf => ({
  queues: Object.keys(tf.resource?.awscc_sqs_queue ?? {}), locals: tf.locals,
  o3: evalCase('and-pseudo', tf, tf.output.O3.value, [
    { vars: { ...PROD, region: 'us-east-1' }, expect: 'yes' }, { vars: { ...PROD, region: 'eu-west-1' }, expect: 'no' }, { vars: { ...DEV, region: 'us-east-1' }, expect: 'no' }]),
  o4: evalCase('or-not-partial', tf, tf.output.O4.value, [{ vars: PROD, expect: 'prod' }, { vars: DEV, expect: 'notprod' }]),
}));

// 6. resource / output Condition with deploy-time input: loud; the parameter pin makes it synth-time
run('resource-deploy-error', s => { const q = new sqs.CfnQueue(s, 'Q', {}); q.cfnOptions.condition = isProd(s, env(s)); }, () => 'unexpected');
run('output-deploy-error', s => { new CfnOutput(s, 'O', { value: 'x', condition: isProd(s, env(s)) }); }, () => 'unexpected');
for (const v of ['prod', 'dev']) {
  run(`pin-${v}`, s => {
    const c = isProd(s, env(s));
    const q = new sqs.CfnQueue(s, 'Q', { queueName: Fn.join('-', ['q', Fn.ref('Env')]) });
    q.cfnOptions.condition = c;
    new CfnOutput(s, 'O', { value: Fn.conditionIf(c.logicalId, 'p', 'd').toString() });
  }, tf => ({ queues: tf.resource?.awscc_sqs_queue ?? {}, variable: tf.variable ?? null, out: tf.output.O.value }), { context: { '@cdktn/bridge:parameterValues': { Env: v } } });
}

// 7. reference to a resource a false condition removed: loud (CloudFormation rejects it too)
run('ref-to-absent', s => {
  const f = new CfnCondition(s, 'F', { expression: Fn.conditionEquals('a', 'b') });
  const q = new sqs.CfnQueue(s, 'Gone', {}); q.cfnOptions.condition = f;
  new CfnOutput(s, 'O', { value: q.attrArn });
}, () => 'unexpected');

// 8. mappings: constant keys, region key (env-agnostic), default value, lazy, concrete region
run('mapping-const', s => {
  const m = new CfnMapping(s, 'M', { mapping: { us: { ami: 'ami-1', size: '10' }, eu: { ami: 'ami-2', size: '20' } } });
  new sqs.CfnQueue(s, 'Q', { queueName: m.findInMap('us', 'ami'), delaySeconds: Fn.findInMap(m.logicalId, 'eu', 'size') as any, kmsMasterKeyId: m.findInMap('us', 'missing', 'dflt') });
}, tf => ({ q: tf.resource.awscc_sqs_queue.Q, locals: tf.locals ?? null }));
run('mapping-region', s => {
  const m = new CfnMapping(s, 'Amis', { mapping: { 'us-east-1': { ami: 'ami-use1', note: 'a${b}"c' }, 'eu-west-1': { ami: 'ami-euw1', note: 'n' } } });
  new sqs.CfnQueue(s, 'Q', { queueName: m.findInMap(Aws.REGION, 'ami'), kmsMasterKeyId: m.findInMap(Aws.REGION, 'note') });
  new sqs.CfnQueue(s, 'Q2', { queueName: m.findInMap(Aws.REGION, 'ami', 'fallback') });
}, tf => {
  const q = tf.resource.awscc_sqs_queue.Q, q2 = tf.resource.awscc_sqs_queue.Q2;
  return { locals: Object.keys(tf.locals),
    ami: evalCase('map-region', tf, q.queue_name, [{ vars: { region: 'us-east-1' }, expect: 'ami-use1' }, { vars: { region: 'eu-west-1' }, expect: 'ami-euw1' }]),
    note: evalCase('map-region-escaped-leaf', tf, q.kms_master_key_id, [{ vars: { region: 'us-east-1' }, expect: 'a${b}"c' }]),
    dflt: evalCase('map-region-default', tf, q2.queue_name, [{ vars: { region: 'eu-west-1' }, expect: 'ami-euw1' }, { vars: { region: 'ap-south-1' }, expect: 'fallback' }]) };
});
run('mapping-lazy', s => {
  const m = new CfnMapping(s, 'L', { mapping: { 'us-east-1': { v: 'one' }, 'eu-west-1': { v: 'two' } }, lazy: true });
  new sqs.CfnQueue(s, 'Const', { queueName: m.findInMap('eu-west-1', 'v') });
  new sqs.CfnQueue(s, 'Region', { queueName: m.findInMap(Aws.REGION, 'v') });
}, tf => ({ locals: Object.keys(tf.locals ?? {}), constant: tf.resource.awscc_sqs_queue.Const.queue_name,
  region: evalCase('map-lazy-region', tf, tf.resource.awscc_sqs_queue.Region.queue_name, [{ vars: { region: 'us-east-1' }, expect: 'one' }]) }));
run('mapping-concrete-region', s => {
  const m = new CfnMapping(s, 'M', { mapping: { 'us-east-1': { v: 'one' } } });
  new sqs.CfnQueue(s, 'Q', { queueName: m.findInMap(Aws.REGION, 'v') });
}, tf => ({ q: tf.resource.awscc_sqs_queue.Q.queue_name, locals: tf.locals ?? null }), { env: { region: 'us-east-1', account: '000000000000' } });

// 9. custom resource property: branches of different shapes (condition_if), NoValue member, strings as CFN delivers
run('custom-resource', s => {
  const c = isProd(s, env(s));
  const m = new CfnMapping(s, 'OnlyUsEast1', { mapping: { 'us-east-1': { v: 'one' } } });
  new CustomResource(s, 'CR', {
    serviceToken: 'arn:aws:lambda:us-east-1:000000000000:function:h',
    properties: {
      Items: Fn.conditionIf(c.logicalId, [{ a: 1 }, { b: true }], [{ c: 'x' }]), Opt: Fn.conditionIf(c.logicalId, 'o', Aws.NO_VALUE), Keep: 'k',
      Mixed: Fn.conditionIf(c.logicalId, { a: 1 }, 'flat'), // object vs string: condition_if
      Lazy: Fn.conditionIf(c.logicalId, 'x', m.findInMap(Aws.REGION, 'v')), // unselected branch would fail outside us-east-1
    },
  });
}, tf => {
  const cr = res(tf, 'cfncompat_custom_resource')[0];
  return { rp: evalCase('cr-props', tf, cr.resource_properties, [
    { vars: { ...PROD, region: 'eu-west-1' }, expect: { Items: [{ a: '1' }, { b: 'true' }], Keep: 'k', Opt: 'o', Mixed: { a: '1' }, Lazy: 'x' } },
    { vars: { ...DEV, region: 'us-east-1' }, expect: { Items: [{ c: 'x' }], Keep: 'k', Mixed: 'flat', Lazy: 'one' } }]) };
});

// 10. strings: Fn::Join element NoValue, concatenation, special characters in branches (scalar and struct)
run('strings-escaping', s => {
  const c = isProd(s, env(s));
  new sqs.CfnQueue(s, 'Q', {
    queueName: Fn.join('-', ['a', Fn.conditionIf(c.logicalId, 'b', Aws.NO_VALUE) as any, 'c']),
    kmsMasterKeyId: 'pre-' + Fn.conditionIf(c.logicalId, 'x${y}"z\\', Fn.ref('Env')).toString(),
    tags: [Fn.conditionIf(c.logicalId, { Key: 'k"${', Value: 'v\n%{w}' }, { Key: 'plain', Value: Fn.join('', ['$', Fn.ref('Env')]) }) as any],
  });
}, tf => {
  const q = tf.resource.awscc_sqs_queue.Q;
  return {
    join: evalCase('join-element-novalue', tf, q.queue_name, [{ vars: PROD, expect: 'a-b-c' }, { vars: DEV, expect: 'a-c' }]),
    concat: evalCase('concat-escaped', tf, q.kms_master_key_id, [{ vars: PROD, expect: 'pre-x${y}"z\\' }, { vars: DEV, expect: 'pre-dev' }]),
    tags: evalCase('struct-escaped', tf, q.tags, [{ vars: PROD, expect: [{ key: 'k"${', value: 'v\n%{w}' }] }, { vars: DEV, expect: [{ key: 'plain', value: '$dev' }] }]),
  };
});

// 11. an Fn::If as a provider-function argument
run('fn-argument', s => {
  const c = isProd(s, env(s));
  new sqs.CfnQueue(s, 'Q', { queueName: Fn.select(0, Fn.conditionIf(c.logicalId, ['x', 'y'], ['z']) as any) });
}, tf => ({ sel: evalCase('select-over-if', tf, tf.resource.awscc_sqs_queue.Q.queue_name, [{ vars: PROD, expect: 'x' }, { vars: DEV, expect: 'z' }]) }));

// 12. loud refusals: deploy-time If inside a JSON document; synth-time If inside one is folded
run('json-doc-deploy-error', s => {
  const c = isProd(s, env(s));
  new sqs.CfnQueue(s, 'Q', { redrivePolicy: { deadLetterTargetArn: Fn.conditionIf(c.logicalId, 'a', 'b'), maxReceiveCount: 3 } });
}, () => 'unexpected');
run('json-doc-synth-fold', s => {
  const t = new CfnCondition(s, 'T', { expression: Fn.conditionEquals('a', 'a') });
  new sqs.CfnQueue(s, 'Q', { redrivePolicy: { deadLetterTargetArn: Fn.conditionIf(t.logicalId, 'arn:a', 'arn:b'), maxReceiveCount: 3, x: Fn.conditionIf(t.logicalId, Aws.NO_VALUE, 1) } });
}, tf => tf.resource.awscc_sqs_queue.Q.redrive_policy);

// 13. template Rules: a deploy-time assertion becomes a validation of the first variable it reads (!RuleCondition || Assert)
const noValidation = (tf: any) => ({ ...tf, variable: Object.fromEntries(Object.entries<any>(tf.variable ?? {}).map(([k, v]) => { const { validation: _, ...rest } = v; return [k, rest]; })) });
run('rules-deploy-time', s => {
  const e = env(s);
  const d = new CfnParameter(s, 'Domain', { type: 'String' });
  new CfnRule(s, 'R', {
    ruleCondition: Fn.conditionEquals(e.valueAsString, 'prod'),
    assertions: [
      { assert: Fn.conditionEquals(d.valueAsString, 'ai'), assertDescription: 'Domain must be ai in prod' },
      { assert: Fn.conditionNot(Fn.conditionContains(['x', 'y'], d.valueAsString)) },
    ],
  });
  new sqs.CfnQueue(s, 'Q', { queueName: d.valueAsString });
}, (tf, s) => {
  const [a, b] = tf.variable.Domain.validation;
  const t = noValidation(tf);
  return {
    first: evalCase('rule-equals', t, a.condition, [{ vars: { ...PROD, Domain: 'ai' }, expect: true }, { vars: { ...PROD, Domain: 'z' }, expect: false }, { vars: { ...DEV, Domain: 'z' }, expect: true }]),
    firstMessage: a.error_message,
    second: evalCase('rule-not-contains', t, b.condition, [{ vars: { ...PROD, Domain: 'x' }, expect: false }, { vars: { ...PROD, Domain: 'ai' }, expect: true }, { vars: { ...DEV, Domain: 'x' }, expect: true }]),
    secondMessage: b.error_message,
    envValidation: tf.variable.Env.validation ?? null,
    losses: bridge.reportFor(s).losses,
  };
});
// synth-time: a pinned parameter decides the assertion; true emits nothing, false is the error CloudFormation gives
const pinnedRule = (s: cdk.Stack) => new CfnRule(s, 'R', { assertions: [{ assert: Fn.conditionEquals(env(s).valueAsString, 'prod'), assertDescription: 'Env must be prod' }] });
run('rules-synth-true', s => { pinnedRule(s); new sqs.CfnQueue(s, 'Q'); }, tf => ({ variables: tf.variable ?? null }), { context: { '@cdktn/bridge:parameterValues': { Env: 'prod' } } });
run('rules-synth-false', s => { pinnedRule(s); new sqs.CfnQueue(s, 'Q'); }, () => 'unexpected', { context: { '@cdktn/bridge:parameterValues': { Env: 'dev' } } });
// an Assert false at synth under a deploy-time RuleCondition: the validation is !RuleCondition on its first variable
run('rules-synth-false-assert', s => {
  const d = new CfnParameter(s, 'Domain', { type: 'String' });
  new CfnRule(s, 'R', { ruleCondition: Fn.conditionEquals(env(s).valueAsString, 'prod'), assertions: [{ assert: Fn.conditionEquals(d.valueAsString, 'ai'), assertDescription: 'Domain must be ai in prod' }] });
  new sqs.CfnQueue(s, 'Q');
}, tf => {
  const [v] = tf.variable.Env.validation;
  return { env: evalCase('rule-pinned-assert', noValidation(tf), v.condition, [{ vars: PROD, expect: false }, { vars: DEV, expect: true }]), message: v.error_message, variables: Object.keys(tf.variable) };
}, { context: { '@cdktn/bridge:parameterValues': { Domain: 'z' } } });
// a RuleCondition false at synth: the rule does not apply
run('rules-condition-false', s => {
  new CfnRule(s, 'R', { ruleCondition: Fn.conditionEquals('a', 'b'), assertions: [{ assert: Fn.conditionEquals(env(s).valueAsString, 'never') }] });
  new sqs.CfnQueue(s, 'Q');
}, tf => ({ variable: tf.variable }));
// no faithful mapping: an assertion over an SSM-typed parameter (a data source) is a recorded loss
run('rules-ssm-loss', s => {
  const p = new CfnParameter(s, 'Ami', { type: 'AWS::SSM::Parameter::Value<String>', default: '/ami' });
  new CfnRule(s, 'R', { assertions: [{ assert: Fn.conditionEquals(p.valueAsString, 'ami-1'), assertDescription: 'pinned AMI' }] });
  new sqs.CfnQueue(s, 'Q');
}, (tf, s) => ({ losses: bridge.reportFor(s).losses }));
// rule-only intrinsics stay loud refusals
run('rules-each-member-error', s => {
  const p = new CfnParameter(s, 'Subnets', { type: 'CommaDelimitedList', default: 'a,b' });
  new CfnRule(s, 'R', { assertions: [{ assert: Fn.conditionEachMemberEquals(p.valueAsList, 'a') }] });
  new sqs.CfnQueue(s, 'Q');
}, () => 'unexpected');

fs.writeFileSync(path.join(outRoot, 'cases.json'), JSON.stringify(cases, null, 1));
console.log(`${cases.length} eval cases written`);
