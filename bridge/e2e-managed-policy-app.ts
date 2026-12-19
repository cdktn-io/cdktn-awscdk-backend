/**
 * The app of e2e-managed-policy-destroy.sh. Usage: tsx e2e-managed-policy-app.ts <src|copy-of-src> <outdir> <description>
 * Stack Mp: a role with a ManagedPolicy that lists it (its Description is the replacement knob: create-only), and a
 * role whose inline policy is over 10,240 characters, which aws-cdk splits into OverflowPolicy ManagedPolicies.
 * Nothing in it can act: the statements name SQS queues of a placeholder account.
 */
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
const [srcDir, outdir, description] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);

const app = new cdk.App({
  outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1' }),
  context: { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' } },
});
const s = new cdk.Stack(app, 'Mp');
const statement = (q: string) => new iam.PolicyStatement({ actions: ['sqs:SendMessage'], resources: [`arn:aws:sqs:us-east-1:111111111111:${q}`] });
const role = new iam.Role(s, 'Role', { assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com') });
new iam.ManagedPolicy(s, 'Policy', { description, statements: [statement('q')], roles: [role] });
const overflow = new iam.Role(s, 'Overflow', { assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com') });
for (let i = 0; i < 160; i++) { overflow.addToPolicy(statement(`queue-with-a-rather-long-name-to-fill-the-inline-policy-${i}`)); }
app.synth();
