/** Loudness and escaping probes: each case synthesizes a tiny stack. */
import * as fs from 'fs';
import { after } from 'node:test';
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { CdktnSynthesisBackend, resourceFor } from '@cdktn/awscdk-backend';
import { probeSet, readTf } from './test/semantic/harness';

const { probe } = probeSet('probes', 'probes');
let lastStack: cdk.Stack;
function run(name: string, f: (s: cdk.Stack) => void, show?: (tf: any) => any) {
  const outdir = `out/probe-${name}`;
  probe(name, () => {
    fs.rmSync(outdir, { recursive: true, force: true });
    const app = new cdk.App({ outdir, synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1' }), context: { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' } } });
    const s = new cdk.Stack(app, 'P'); lastStack = s;
    f(s); app.synth();
    const tf = readTf(`${outdir}/terraform/stacks/P/cdk.tf.json`);
    return show ? show(tf) : Object.keys(tf.resource ?? {});
  }, { outdir });
}
const q = (tf: any) => Object.values<any>(tf.resource.awscc_sqs_queue)[0];
run('top-level-override', s => { (new sqs.Queue(s, 'Q').node.defaultChild as cdk.CfnResource).addPropertyOverride('BogusTopLevel', 'x'); });
run('nested-override', s => { (new sqs.Queue(s, 'Q', { deadLetterQueue: { queue: new sqs.Queue(s, 'D'), maxReceiveCount: 3 } }).node.defaultChild as cdk.CfnResource).addPropertyOverride('RedrivePolicy.BogusNested', 'y'); }, tf => Object.values<any>(tf.resource.awscc_sqs_queue).map(x => x.redrive_policy).filter(Boolean));
run('resource-key-override', s => { (new sqs.Queue(s, 'Q').node.defaultChild as cdk.CfnResource).addOverride('Version', '1'); });
// a condition false at synth folds away the only resource it guards: the synth succeeds without that queue
run('condition', s => { const c = new cdk.CfnCondition(s, 'C', { expression: cdk.Fn.conditionEquals('a', 'b') }); (new sqs.Queue(s, 'Q').node.defaultChild as cdk.CfnResource).cfnOptions.condition = c; }, tf => ({ awscc_sqs_queue: tf.resource?.awscc_sqs_queue ? 'present' : 'absent' }));
run('raw-intrinsic', s => { (new sqs.Queue(s, 'Q').node.defaultChild as cdk.CfnResource).addPropertyOverride('QueueName', { 'Fn::Sub': '${AWS::StackName}-q' }); });
run('escaping', s => { new sqs.Queue(s, 'Q', { queueName: 'lit-${notatoken}-%{ if true }x%{ endif }' }); }, tf => q(tf).queue_name);
run('fn-sub', s => { const b = new sqs.Queue(s, 'B'); const bl = s.resolve((b.node.defaultChild as cdk.CfnResource).logicalId); new sqs.Queue(s, 'Q', { queueName: cdk.Fn.sub('${AWS::StackName}-${Name}-${' + bl + '.QueueName}-${!Literal}', { Name: 'n' }) }); }, tf => q(tf).queue_name ?? Object.values<any>(tf.resource.awscc_sqs_queue).map(x => x.queue_name));
run('retain', s => { new sqs.Queue(s, 'Q', { removalPolicy: cdk.RemovalPolicy.RETAIN }); }, tf => require('@cdktn/awscdk-backend').reportFor(lastStack).losses);
run('early-handle', s => { const qq = new sqs.Queue(s, 'Q'); const cc: any = resourceFor(qq.node.defaultChild as cdk.CfnResource); cc.addOverride('lifecycle.create_before_destroy', true); (qq.node.defaultChild as cdk.CfnResource).overrideLogicalId('Renamed'); }, tf => tf.resource.awscc_sqs_queue);
// the typed-class audit: a Cc that renders less than the fragment asks for must fail the synth
run('typed-drop-audit', s => {
  const qq = new sqs.Queue(s, 'Q', { visibilityTimeout: cdk.Duration.seconds(42) });
  const cc: any = resourceFor(qq.node.defaultChild as cdk.CfnResource);
  const orig = cc.synthesizeAttributes.bind(cc);
  cc.synthesizeAttributes = () => { const a = orig(); delete a.visibility_timeout; return a; };
});
// literal round-trip: the same tricky text in a plain position, inside jsonencode, a provider function and a concat
const TRICKY = 'q"uote back\\slash nl\nend tab\t ${notatoken} %{ if true }d%{ endif } $${pre} bell\b';
run('roundtrip', s => {
  const qq = new sqs.Queue(s, 'Q');
  new cdk.CfnOutput(s, 'Plain', { value: TRICKY });
  new cdk.CfnOutput(s, 'InJson', { value: s.toJsonString({ t: TRICKY, arn: qq.queueArn }) });
  new cdk.CfnOutput(s, 'InFn', { value: cdk.Fn.base64(TRICKY) });
  new cdk.CfnOutput(s, 'InConcat', { value: `${TRICKY}|${qq.queueName}` });
}, tf => Object.keys(tf.output));
after(() => { if (fs.existsSync('out/probe-roundtrip')) { fs.writeFileSync('out/probe-roundtrip/tricky.json', JSON.stringify(TRICKY)); } }); // for roundtrip-check.js
