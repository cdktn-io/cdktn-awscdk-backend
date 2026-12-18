/**
 * The T1 tests. Each spec: name, synth(ctx) → cloud assembly dir, and optional beforeSynth/prepare/check/update/
 * checkUpdate/afterDestroy hooks, `fakes` / ctx.fakes (resources the guard accepts although they are blobs, each with a
 * reason), `allowLeftovers` (service-side items destroy may leave, as on AWS), `retainPolicy` (synth option; the tier
 * uses 'record' otherwise) and `expectFailAt` (negative tests).
 * Checks read the emulator's service APIs, not Terraform state, so a check passes only when the effect is real.
 */
const fs = require('fs');
const path = require('path');
const synth = require('../lib/synth');
const { fakeIamRoles } = require('../lib/fake-iam-roles');
const CDKTN = require('../lib/image').selected().flavour === 'cdktn';

const asm = (ctx, n = 'asm') => path.join(ctx.dir, n);
const eq = (what, got, want) => { if (got !== want) throw new Error(`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); };
const LAMBDA_LOGS = /^\/aws\/lambda\//; // the Lambda runtime creates its log group; it outlives a destroy on AWS too

const named = [
  {
    name: 'showcase-c-sfn',
    about: 'showcase app C (Step Functions, Lambda, SQS, DynamoDB); IAM roles real on the cdktn image, declared fakes on the stock pin; an execution; one in-place update',
    synth: ctx => synth.showcase('c', 'agnostic', asm(ctx), ctx.log),
    // the cdktn patch image creates IAM roles for real; the stock pin still needs the IAM stand-ins (lib/fake-iam-roles.js)
    prepare: ctx => ctx.note(CDKTN ? 'IAM roles real (cdktn image, no stand-ins)' : 'fake IAM roles', true, CDKTN ? '' : fakeIamRoles(ctx, 'SfnApp')),
    allowLeftovers: [LAMBDA_LOGS],
    check: ctx => {
      const sm = ctx.outputs('SfnApp').StateMachineArn;
      const ex = ctx.awsJson(['stepfunctions', 'start-execution', '--state-machine-arn', sm, '--input', '{"n":1}']).executionArn;
      let d;
      for (let i = 0; i < 60; i++) { d = ctx.awsJson(['stepfunctions', 'describe-execution', '--execution-arn', ex]); if (d.status !== 'RUNNING') break; require('child_process').execSync('sleep 1'); }
      eq('execution status', d.status, 'SUCCEEDED');
      const table = ctx.awsJson(['dynamodb', 'list-tables']).TableNames[0];
      const items = ctx.awsJson(['dynamodb', 'scan', '--table-name', table]).Count;
      if (items < 1) throw new Error('the DynamoDB task wrote no item');
      const q = ctx.outputs('SfnApp').QueueUrl;
      const n = ctx.awsJson(['sqs', 'get-queue-attributes', '--queue-url', q, '--attribute-names', 'ApproximateNumberOfMessages']).Attributes.ApproximateNumberOfMessages;
      if (Number(n) < 1) throw new Error('the SQS task sent no message');
      return `execution SUCCEEDED; table items ${items}; queue messages ${n}`;
    },
    update: ctx => ctx.editStack('SfnApp', j => {
      const r = j.resource;
      for (const v of Object.values(r.awscc_lambda_function)) v.timeout = 42;
      for (const v of Object.values(r.awscc_sqs_queue)) v.visibility_timeout = 55;
      for (const v of Object.values(r.awscc_dynamodb_table)) v.tags = [...(v.tags || []), { key: 'Upd', value: '1' }];
    }),
    checkUpdate: ctx => {
      const fn = ctx.awsJson(['lambda', 'list-functions']).Functions[0];
      eq('lambda timeout', fn.Timeout, 42);
      const q = ctx.outputs('SfnApp').QueueUrl;
      eq('queue visibility', ctx.awsJson(['sqs', 'get-queue-attributes', '--queue-url', q, '--attribute-names', 'VisibilityTimeout']).Attributes.VisibilityTimeout, '55');
      const t = ctx.awsJson(['dynamodb', 'describe-table', '--table-name', ctx.awsJson(['dynamodb', 'list-tables']).TableNames[0]]).Table.TableArn;
      const tags = ctx.awsJson(['dynamodb', 'list-tags-of-resource', '--resource-arn', t]).Tags;
      if (!tags.some(x => x.Key === 'Upd' && x.Value === '1')) throw new Error(`table tags ${JSON.stringify(tags)} lack Upd=1`);
      return 'lambda timeout 42, queue visibility 55, table tag Upd=1 read back from the services';
    },
  },
  {
    name: 'crossstack-s3-remote-state',
    about: 'Producer/Consumer with S3 state in the emulator and terraform_remote_state; a producer-side rename reaches the consumer',
    synth: ctx => synth.tierApp('crossstack.ts', ['v1'], asm(ctx), ctx.log, { EMU: ctx.endpoint }),
    check: ctx => {
      const keys = (ctx.awsJson(['s3api', 'list-objects-v2', '--bucket', 'tfstate', '--prefix', 'xs/']).Contents || []).map(o => o.Key);
      for (const k of ['xs/Producer.tfstate', 'xs/Consumer.tfstate']) if (!keys.includes(k)) throw new Error(`no ${k} in the emulator's S3 (have ${keys})`);
      const consumer = JSON.parse(fs.readFileSync(path.join(ctx.dir, 'Consumer.state.json'), 'utf8'));
      if (!JSON.stringify(consumer).includes('"type":"terraform_remote_state"')) throw new Error('consumer state has no terraform_remote_state');
      return topicAndParam(ctx, 'xs-q-v1');
    },
    update: ctx => ctx.install(synth.tierApp('crossstack.ts', ['v2'], asm(ctx, 'asm-v2'), ctx.log, { EMU: ctx.endpoint }), { keepState: true }),
    checkUpdate: ctx => {
      const topics = ctx.awsJson(['sns', 'list-topics']).Topics.map(t => t.TopicArn);
      if (topics.some(t => t.endsWith(':xs-q-v1-topic'))) throw new Error('the v1 topic survived the rename');
      return topicAndParam(ctx, 'xs-q-v2');
    },
  },
  {
    name: 'cfncompat-python-custom-resource',
    about: 'Python Lambda custom resource through cfncompat: Create, Update (property change) and Delete, response bucket by option',
    prepare: ctx => {
      const trust = JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }] });
      const c = ctx.aws(['iam', 'create-role', '--role-name', 't1-pycr-handler', '--assume-role-policy-document', trust]);
      const a = ctx.aws(['iam', 'attach-role-policy', '--role-name', 't1-pycr-handler', '--policy-arn', 'arn:aws:iam::aws:policy/AdministratorAccess']);
      ctx.note('imported role pre-created through IAM', !c.code && !a.code, c.code || a.code ? (c.out + a.out).trim().slice(0, 300) : 't1-pycr-handler');
    },
    synth: ctx => synth.tierApp('python-cr.ts', ['v1'], asm(ctx), ctx.log),
    allowLeftovers: [LAMBDA_LOGS],
    check: ctx => paramIs(ctx, '/t1/pycr/echo', 'v1-Create'),
    update: ctx => ctx.install(synth.tierApp('python-cr.ts', ['v2'], asm(ctx, 'asm-v2'), ctx.log), { keepState: true }),
    checkUpdate: ctx => paramIs(ctx, '/t1/pycr/echo', 'v2-Update'),
  },
  {
    name: 'cfncompat-pseudo-and-data-sources',
    about: 'pseudo parameters, Fn::GetAZs, an SSM-typed CfnParameter and cfncompat functions, no AWS resource',
    prepare: ctx => {
      const r = ctx.aws(['ssm', 'put-parameter', '--name', '/t1/pseudo/value', '--type', 'String', '--value', 'from-ssm']);
      ctx.note('fixture SSM parameter', r.code === 0, r.code ? r.out.trim().slice(0, 300) : '/t1/pseudo/value');
    },
    synth: ctx => synth.tierApp('pseudo.ts', [], asm(ctx), ctx.log),
    check: ctx => {
      const o = ctx.outputs('Pseudo');
      const azs = ctx.awsJson(['ec2', 'describe-availability-zones', '--query', 'AvailabilityZones[].ZoneName']).join(',');
      eq('Account', o.Account, '000000000000'); eq('Region', o.Region, 'us-east-1'); eq('Partition', o.Partition, 'aws');
      eq('UrlSuffix', o.UrlSuffix, 'amazonaws.com'); eq('StackName', o.StackName, 'Pseudo');
      if (!/^arn:aws:cloudformation:us-east-1:000000000000:stack\/Pseudo\/[0-9a-f-]{36}$/.test(o.StackId)) throw new Error(`StackId ${o.StackId}`);
      eq('Azs (EC2 DescribeAvailabilityZones)', o.Azs, azs); eq('Sub', o.Sub, 'us-east-1/000000000000/aws');
      eq('Base64', o.Base64, 'aGVsbG8='); eq('Cidr', o.Cidr, '10.0.1.0/24'); eq('SsmValue', o.SsmValue, 'from-ssm');
      return `11 outputs match; AZs ${azs}`;
    },
  },
  {
    name: 'retain-forget-default',
    about: "the bridge default retainPolicy 'forget': a rename forgets the old table and creates the new one; destroy deletes the queue and forgets both tables (still in DynamoDB, gone from state), which the test then deletes",
    retainPolicy: 'forget',
    synth: ctx => synth.tierApp('retain.ts', ['v1'], asm(ctx), ctx.log),
    check: ctx => {
      const r = JSON.parse(fs.readFileSync(path.join(ctx.stackDir('Retain'), 'cdk.tf.json'), 'utf8')).resource;
      const life = t => Object.values(r[t]).map(v => v.lifecycle && v.lifecycle.destroy);
      eq('table lifecycle.destroy', JSON.stringify(life('awscc_dynamodb_table')), '[false]');
      eq('queue lifecycle.destroy', JSON.stringify(life('awscc_sqs_queue')), '[null]');
      eq('tables', tables(ctx), 't1-retain-v1');
      return 'table has destroy = false, queue has none; t1-retain-v1 in DynamoDB';
    },
    update: ctx => ctx.install(synth.tierApp('retain.ts', ['v2'], asm(ctx, 'asm-v2'), ctx.log), { keepState: true }),
    checkUpdate: ctx => {
      eq('tables', tables(ctx), 't1-retain-v1,t1-retain-v2');
      eq('table in state', stateTables(ctx), 't1-retain-v2');
      return 'the replacement forgot t1-retain-v1 (still in DynamoDB) and created t1-retain-v2';
    },
    afterDestroy: ctx => {
      const left = ((ctx.state('Retain').values || {}).root_module || {}).resources || [];
      eq('managed resources in state', left.filter(x => x.mode === 'managed').length, 0);
      eq('tables', tables(ctx), 't1-retain-v1,t1-retain-v2');
      if (!ctx.aws(['sqs', 'get-queue-url', '--queue-name', 't1-retain-deleted']).code) throw new Error('the queue survived destroy');
      for (const t of ['t1-retain-v1', 't1-retain-v2']) ctx.awsJson(['dynamodb', 'delete-table', '--table-name', t]);
      return 'state empty; both tables forgotten and still in DynamoDB (deleted by the test); queue deleted';
    },
  },
  {
    name: 'guard-rejects-blob',
    about: 'negative test: a blob type (IAM role on the stock pin, Logs QueryDefinition on the cdktn image) applies "successfully" as an empty Cloud Control record; the guard must fail the run',
    synth: ctx => synth.tierApp('blob-role.ts', CDKTN ? ['cdktn'] : [], asm(ctx), ctx.log),
    expectFailAt: 'initial guard',
  },
];

function topicAndParam(ctx, q) {
  const topics = ctx.awsJson(['sns', 'list-topics']).Topics.map(t => t.TopicArn);
  if (!topics.some(t => t.endsWith(`:${q}-topic`))) throw new Error(`no topic ${q}-topic in SNS (have ${topics})`);
  const url = ctx.awsJson(['sqs', 'get-queue-url', '--queue-name', q]).QueueUrl;
  const arn = ctx.awsJson(['sqs', 'get-queue-attributes', '--queue-url', url, '--attribute-names', 'QueueArn']).Attributes.QueueArn;
  return paramIs(ctx, '/xs/queue-arn', arn) + `; topic ${q}-topic`;
}

const tables = ctx => ctx.awsJson(['dynamodb', 'list-tables']).TableNames.sort().join(',');
const stateTables = ctx => JSON.parse(fs.readFileSync(path.join(ctx.dir, 'Retain.state.json'), 'utf8')).values.root_module.resources
  .filter(x => x.type === 'awscc_dynamodb_table').map(x => x.values.table_name).join(',');

function paramIs(ctx, name, want) {
  eq(`SSM ${name}`, ctx.awsJson(['ssm', 'get-parameter', '--name', name]).Parameter.Value, want);
  return `${name} = ${want}`;
}

/** corpus apps: emulator/corpus/selection.json (written by corpus/select.js from the round-3 sweep) */
function corpusTests() {
  const f = path.join(__dirname, '..', 'corpus', CDKTN ? 'selection-cdktn.json' : 'selection.json');
  if (!fs.existsSync(f)) return [];
  return JSON.parse(fs.readFileSync(f, 'utf8')).selected.map(a => ({
    name: `corpus:${a.id}`,
    about: `${a.file} (${a.types.join(', ')})`,
    synth: ctx => synth.corpus(a.id, a.file, ctx.dir, ctx.log),
  }));
}

function resolve(names) {
  const corpus = corpusTests();
  const all = [...named, ...corpus];
  const out = [];
  for (const n of names) {
    if (n === 'all') out.push(...all);
    else if (n === 'named') out.push(...named);
    else if (n === 'corpus') out.push(...corpus);
    else {
      const t = all.find(x => x.name === n || x.name === `corpus:${n}`);
      if (!t) throw new Error(`unknown test ${n}; have: ${all.map(x => x.name).join(', ')}`);
      out.push(t);
    }
  }
  return out;
}

module.exports = { resolve, named, corpusTests };
