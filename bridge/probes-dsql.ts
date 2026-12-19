/**
 * Aurora DSQL coverage probe (aws-cdk-lib/aws-dsql is L1 only; no sweep app covers it). Usage: tsx probes-dsql.ts <src|copy-of-src> <outdir>
 * - app: a dsql.CfnCluster as an application builds it (deletion protection, tags, RETAIN, an IAM grant on the ARN
 *   from stack.formatArn over cluster.ref, outputs of Ref and the typed attributes);
 * - all-props: every CloudFormation property of AWS::DSQL::Cluster set, so hydration must map each one;
 * - getatt-nested: EncryptionDetails.KmsKeyArn, a sub-attribute CloudFormation documents but aws-cdk-lib's spec
 *   and the bridge data do not list (EncryptionDetails is one object attribute there).
 * Each case prints OK/ERROR, the awscc_dsql_cluster block, the outputs, the policy and the report's losses and warnings.
 * `validate-dsql.sh` runs terraform/tofu validate on every case that synthesizes.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as dsql from 'aws-cdk-lib/aws-dsql';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);

function run(name: string, f: (s: cdk.Stack) => any, show: (t: any, s: cdk.Stack) => any) {
  const outdir = path.join(outRoot, name);
  fs.rmSync(outdir, { recursive: true, force: true });
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1' }), context: { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' } } });
  try {
    const s = new cdk.Stack(app, 'P');
    f(s);
    app.synth();
    const t = JSON.parse(fs.readFileSync(path.join(outdir, 'terraform', 'stacks', 'P', 'cdk.tf.json'), 'utf8'));
    console.log(name, 'OK', JSON.stringify(show(t, s)));
  } catch (e: any) { console.log(name, 'ERROR', String(e.message).split('\n')[0].slice(0, 300)); }
}
const strip = (b: any) => { const { '//': _, ...rest } = b; return rest; };
const firstOf = (t: any, type: string) => strip(Object.values<any>(t.resource[type])[0]);
const outputs = (t: any) => Object.fromEntries(Object.entries<any>(t.output ?? {}).map(([k, v]) => [k, v.value]));
const report = (s: cdk.Stack) => { const r = bridge.reportFor(s); return { losses: r.losses, warnings: r.warnings }; };

run('app', s => {
  const cluster = new dsql.CfnCluster(s, 'Cluster', {
    deletionProtectionEnabled: true,
    tags: [{ key: 'team', value: 'payments' }, { key: 'env', value: 'prod' }],
  });
  cluster.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
  const role = new iam.Role(s, 'App', { assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com') });
  role.addToPolicy(new iam.PolicyStatement({
    actions: ['dsql:DbConnect'],
    resources: [s.formatArn({ service: 'dsql', resource: 'cluster', resourceName: cluster.ref })],
  }));
  new cdk.CfnOutput(s, 'Ref', { value: cluster.ref });
  new cdk.CfnOutput(s, 'Endpoint', { value: cluster.getAtt('Endpoint').toString() });
  new cdk.CfnOutput(s, 'Identifier', { value: cluster.attrIdentifier });
  new cdk.CfnOutput(s, 'Arn', { value: cluster.attrResourceArn });
  new cdk.CfnOutput(s, 'VpcEndpointServiceName', { value: cluster.attrVpcEndpointServiceName });
  new cdk.CfnOutput(s, 'VpcEndpoint', { value: cluster.attrVpcEndpoint });
  new cdk.CfnOutput(s, 'Status', { value: cluster.attrStatus });
}, (t, s) => ({ cluster: firstOf(t, 'awscc_dsql_cluster'), policy: firstOf(t, 'awscc_iam_role_policy').policy_document, outputs: outputs(t), ...report(s) }));

run('all-props', s => {
  const key = new kms.Key(s, 'Key');
  new dsql.CfnCluster(s, 'Cluster', {
    deletionProtectionEnabled: false,
    kmsEncryptionKey: key.keyArn,
    metricGroups: [{ metricGroup: 'STATEMENT_STATISTICS' }],
    multiRegionProperties: { witnessRegion: 'us-west-2', clusters: ['arn:aws:dsql:us-east-2:111111111111:cluster/abc'] },
    policyDocument: JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Deny', Principal: '*', Action: 'dsql:*', Resource: '*', Condition: { Bool: { 'aws:SecureTransport': 'false' } } }] }),
    tags: [{ key: 'k', value: 'v' }],
  });
}, (t, s) => ({ cluster: firstOf(t, 'awscc_dsql_cluster'), ...report(s) }));

run('getatt-nested', s => {
  const cluster = new dsql.CfnCluster(s, 'Cluster', {});
  new cdk.CfnOutput(s, 'KmsKeyArn', { value: cluster.getAtt('EncryptionDetails.KmsKeyArn').toString() });
}, t => outputs(t));
