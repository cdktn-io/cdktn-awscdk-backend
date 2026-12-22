/**
 * Bridge-owned rendering probes (outputs, custom-resource properties, provider-function arguments, for_each maps,
 * toTf, Stack.toJsonString).
 * Writes <outdir>/cases.json: [{name, rendered, expected, kind}] — rendered is the cdk.tf.json string (a template),
 * expected the value it must evaluate to when every reference `x.y.attr` is the text ATTR (upper case).
 * eval-canon-probes.sh evaluates them with terraform/tofu console.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { DataResource } from 'cdktn';
import { probeSet, readTf, srcDir } from './test/semantic/harness';
const { probe, outRoot: outdir } = probeSet('canon');
const { CdktnSynthesisBackend, terraformStackFor } = require(`./${srcDir}`);

const TRICKY = 'q"uote back\\slash nl\nend tab\t ${notatoken} %{ if true }d%{ endif } $${pre} bell\b';
const QN = 'QUEUE_NAME';
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

probe('renderings', () => {
  fs.rmSync(outdir, { recursive: true, force: true });
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1' }), context: { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' } } });
  const s = new cdk.Stack(app, 'P');
  const d = new sqs.Queue(s, 'D');
  const qn = d.queueName;
  const expected: Record<string, { v: string; kind: 'text' | 'base64' | 'json' }> = {};
  const out = (name: string, value: string, v: string, kind: 'text' | 'base64' | 'json' = 'text') => {
    new cdk.CfnOutput(s, name, { value }); expected[`output.${name}`] = { v, kind };
  };
  out('OutDollar', `a$${qn}`, `a$${QN}`);
  out('OutTricky', TRICKY, TRICKY);
  out('OutBareCr', 'a\rb${c}', 'a\rb${c}');
  out('B64Dollar', cdk.Fn.base64(`a$${qn}`), b64(`a$${QN}`), 'base64');
  out('B64Quote', cdk.Fn.base64('q"uote'), b64('q"uote'), 'base64');
  out('B64Tricky', cdk.Fn.base64(TRICKY), b64(TRICKY), 'base64');
  out('SubVarDollar', cdk.Fn.sub('x-${V}', { V: `a$${qn}` }), `x-a$${QN}`);
  out('SubVarQuote', cdk.Fn.sub('x-${V}', { V: 'q"uote' }), 'x-q"uote');
  out('SubBody', cdk.Fn.sub('q"u ${!Lit} \\ ${V}', { V: 'v' }), 'q"u ${Lit} \\ v');
  out('SelectDollar', cdk.Fn.select(0, [`a$${qn}`, 'z']), `a$${QN}`);
  out('JoinDollar', cdk.Fn.join('', ['a$', qn]), `a$${QN}`);
  out('JoinTokenList', cdk.Fn.join('a$"', cdk.Fn.split(',', `x,${qn}`)), `xa$"${QN}`);
  out('Json', s.toJsonString({ t: 'a$', u: `a$${qn}`, q: TRICKY, arn: d.queueArn }), JSON.stringify({ t: 'a$', u: `a$${QN}`, q: TRICKY, arn: 'ARN' }), 'json');
  out('JsonStatic', s.toJsonString({ b: 'x${y}', a: [2, 1] }), JSON.stringify({ b: 'x${y}', a: [2, 1] }), 'json');
  // custom resource properties (template positions of resource_properties)
  new cdk.CfnResource(s, 'C', { type: 'Custom::Thing', properties: { ServiceToken: d.queueArn, P: `a$${qn}`, Q: TRICKY, 'K${x}': 'v', N: 5 } });
  expected['cr.P'] = { v: `a$${QN}`, kind: 'text' };
  expected['cr.Q'] = { v: TRICKY, kind: 'text' };
  expected['cr.K${x}'] = { v: 'v', kind: 'text' };
  expected['cr.N'] = { v: '5', kind: 'text' };
  // for_each map of a decomposed IAM::Policy: a principal whose name mixes "a$" and a token
  const role = iam.Role.fromRoleName(s, 'R', `a$${qn}`);
  new iam.Policy(s, 'Pol', { roles: [role], statements: [new iam.PolicyStatement({ actions: ['sqs:SendMessage'], resources: ['*'] })] });
  expected['foreach'] = { v: `a$${QN}`, kind: 'text' };
  // toTf: aws-cdk values inside a cdktn construct (position unknown to the bridge)
  new DataResource(terraformStackFor(s), 'TfData', { input: { mixed: `a$${qn}`, lazyLit: cdk.Lazy.string({ produce: () => 'q"${x}' }) } });
  expected['totf.mixed'] = { v: `a$${QN}`, kind: 'text' };
  expected['totf.lazyLit'] = { v: 'q"${x}', kind: 'text' };

  const cases: any[] = [];
  app.synth();
  const tf = readTf(path.join(outdir, 'terraform/stacks/P/cdk.tf.json'));
  const rendered: Record<string, any> = {};
  for (const [k, o] of Object.entries<any>(tf.output ?? {})) { rendered[`output.${k}`] = o.value; }
  const cr = Object.values<any>(tf.resource.cfncompat_custom_resource ?? {})[0];
  for (const [k, v] of Object.entries<any>(cr?.resource_properties ?? {})) { rendered[`cr.${k}`] = v; }
  // the odd key is a template too: evaluate the key text itself
  const odd = Object.keys(cr?.resource_properties ?? {}).find(k => !['P', 'Q', 'N'].includes(k));
  rendered['cr.K${x}'] = odd !== undefined ? cr.resource_properties[odd] : undefined;
  rendered['crkey'] = odd;
  expected['crkey'] = { v: 'K${x}', kind: 'text' };
  const pol = Object.values<any>(tf.resource.awscc_iam_role_policy ?? {})[0];
  rendered.foreach = pol ? Object.values<any>(pol.for_each)[0] : undefined;
  const td = Object.values<any>(tf.resource.terraform_data ?? {})[0];
  rendered['totf.mixed'] = td?.input?.mixed;
  rendered['totf.lazyLit'] = td?.input?.lazyLit;
  for (const [name, e] of Object.entries(expected)) { cases.push({ name, rendered: rendered[name], expected: e.v, kind: e.kind }); }
  fs.writeFileSync(path.join(outdir, 'cases.json'), JSON.stringify(cases, null, 1));
  return cases.map(({ name, rendered, expected: e, kind }) => ({ name, rendered, expected: e, kind }));
}, { outdir });
