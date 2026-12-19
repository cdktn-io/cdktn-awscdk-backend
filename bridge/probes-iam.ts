/**
 * Managed policy attachment probes. Usage: tsx probes-iam.ts <src|copy-of-src> <outdir>
 * Each case synthesizes a small app with the bridge and prints OK/ERROR plus, over every stack directory: the
 * roles/users/groups and lifecycle of each awscc_iam_managed_policy, the managed_policy_arns of each role, user and
 * group, the depends_on of every other resource that has one, and the report's notes on managed policies (root and
 * nested stacks). `validate-iam.sh` runs terraform/tofu validate on every case.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);
fs.mkdirSync(outRoot, { recursive: true });

const CTX = { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' } };
const PRINCIPALS = ['awscc_iam_role', 'awscc_iam_user', 'awscc_iam_group'];
const NOTE = /ManagedPolic|managed polic|detach/i;
const pick = (o: any, keys: string[]) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));

function run(name: string, build: (app: cdk.App) => void) {
  const outdir = path.join(outRoot, name);
  fs.rmSync(outdir, { recursive: true, force: true });
  try {
    const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1' }), context: CTX });
    build(app);
    app.synth();
    const out: Record<string, any> = {};
    const stacksDir = path.join(outdir, 'terraform', 'stacks');
    for (const st of fs.readdirSync(stacksDir).sort()) {
      const tf = JSON.parse(fs.readFileSync(path.join(stacksDir, st, 'cdk.tf.json'), 'utf8'));
      const s: Record<string, any> = {};
      for (const [t, rs] of Object.entries<any>(tf.resource ?? {})) {
        for (const [n, r] of Object.entries<any>(rs)) {
          const v = t === 'awscc_iam_managed_policy' ? pick(r, ['roles', 'users', 'groups', 'lifecycle', 'depends_on'])
            : PRINCIPALS.includes(t) ? pick(r, ['managed_policy_arns', 'lifecycle', 'depends_on'])
              : pick(r, ['depends_on']);
          if (Object.keys(v).length || t === 'awscc_iam_managed_policy') { s[`${t}.${n}`] = v; }
        }
      }
      out[st] = s;
    }
    const stacks = app.node.findAll().filter(c => cdk.Stack.isStack(c));
    const notes = (k: 'losses' | 'warnings') => stacks.flatMap(x => bridge.reportFor(x)[k].filter((l: string) => NOTE.test(l)));
    console.log(name, 'OK', JSON.stringify({ stacks: out, losses: notes('losses'), warnings: notes('warnings') }));
  } catch (e: any) { console.log(name, 'ERROR', String(e.message).split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('Validation failed') && !l.startsWith('If you wish')).join(' | ').slice(0, 1200)); }
}

const lambdaRole = (s: Construct, id: string, props: Partial<iam.RoleProps> = {}) =>
  new iam.Role(s, id, { assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'), ...props });
const statement = (resource = 'arn:aws:sqs:us-east-1:111111111111:q') => new iam.PolicyStatement({ actions: ['sqs:SendMessage'], resources: [resource] });

// (1) a role and a ManagedPolicy listing it; the role already lists an AWS managed policy (the list is extended)
run('role', app => {
  const s = new cdk.Stack(app, 'P');
  const role = lambdaRole(s, 'Role', { managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('ReadOnlyAccess')] });
  new iam.ManagedPolicy(s, 'Policy', { statements: [statement()], roles: [role] });
});
// (2) aws-cdk's Role splits a policy over 10,240 characters into OverflowPolicy ManagedPolicies that list the role
run('overflow', app => {
  const s = new cdk.Stack(app, 'P');
  const role = lambdaRole(s, 'Role');
  for (let i = 0; i < 160; i++) { role.addToPolicy(statement(`arn:aws:sqs:us-east-1:111111111111:queue-with-a-rather-long-name-to-fill-the-inline-policy-${i}`)); }
});
// (3) the policy grants iam:PassRole on the role it lists: moving it would make the role and the policy refer to each other
run('cycle', app => {
  const s = new cdk.Stack(app, 'P');
  const role = lambdaRole(s, 'Role');
  new iam.ManagedPolicy(s, 'Policy', { statements: [new iam.PolicyStatement({ actions: ['iam:PassRole'], resources: [role.roleArn] })], roles: [role] });
});
// (5) a resource with DependsOn the policy: it also waits for the role, whose update now attaches the policy
run('depends-on', app => {
  const s = new cdk.Stack(app, 'P');
  const policy = new iam.ManagedPolicy(s, 'Policy', { statements: [statement()], roles: [lambdaRole(s, 'Role')] });
  new sqs.Queue(s, 'Queue').node.addDependency(policy);
});
// (6) a user and a group
run('user-group', app => {
  const s = new cdk.Stack(app, 'P');
  new iam.ManagedPolicy(s, 'Policy', { statements: [statement()], users: [new iam.User(s, 'User')], groups: [new iam.Group(s, 'Group')] });
});
// (7) one principal is removed by a Condition that is false at synth (the template's Fn::If shape); the other moves
run('condition-false', app => {
  const s = new cdk.Stack(app, 'P');
  const off = new cdk.CfnCondition(s, 'Off', { expression: cdk.Fn.conditionEquals('a', 'b') });
  const kept = lambdaRole(s, 'Kept');
  const gone = lambdaRole(s, 'Gone');
  (gone.node.defaultChild as cdk.CfnResource).cfnOptions.condition = off;
  new iam.CfnManagedPolicy(s, 'Policy', {
    policyDocument: new iam.PolicyDocument({ statements: [statement()] }),
    roles: [kept.roleName, cdk.Fn.conditionIf(off.logicalId, gone.roleName, cdk.Aws.NO_VALUE).toString()],
  });
});
// (8a) the role in the parent, the policy in a nested stack (a nested parameter): flattened into one module, it moves
run('nested-parent-role', app => {
  const s = new cdk.Stack(app, 'P');
  const role = lambdaRole(s, 'Role');
  new iam.ManagedPolicy(new cdk.NestedStack(s, 'Child'), 'Policy', { statements: [statement()], roles: [role] });
});
// (8b) the role in a nested stack, the policy in the parent (a nested output); DependsOn the policy waits for the role
run('nested-child-role', app => {
  const s = new cdk.Stack(app, 'P');
  const role = lambdaRole(new cdk.NestedStack(s, 'Child'), 'Role');
  const policy = new iam.ManagedPolicy(s, 'Policy', { statements: [statement()], roles: [role] });
  new sqs.Queue(s, 'Queue').node.addDependency(policy);
});
// (8c) the role in another top-level stack (Fn::ImportValue): B's list stays; A's own policy of that role stays too
run('other-stack-shared', app => {
  const a = new cdk.Stack(app, 'A');
  const role = lambdaRole(a, 'Role');
  new iam.ManagedPolicy(a, 'Own', { statements: [statement()], roles: [role] });
  new iam.ManagedPolicy(new cdk.Stack(app, 'B'), 'Policy', { statements: [statement()], roles: [role] });
});
// (9) a named policy: create_before_destroy too (a replacement that keeps the name fails, as in CloudFormation)
run('named', app => {
  const s = new cdk.Stack(app, 'P');
  new iam.ManagedPolicy(s, 'Policy', { managedPolicyName: 'fixed-name', statements: [statement()], roles: [lambdaRole(s, 'Role')] });
});
// a retained role (destroy forgets it, still attached) and a policy that is not retained
run('retained-role', app => {
  const s = new cdk.Stack(app, 'P');
  const role = lambdaRole(s, 'Role');
  role.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
  new iam.ManagedPolicy(s, 'Policy', { statements: [statement()], roles: [role] });
});
// Roles is one list token: nothing to move
run('list-token', app => {
  const s = new cdk.Stack(app, 'P');
  const names = new cdk.CfnParameter(s, 'RoleNames', { type: 'CommaDelimitedList' });
  new iam.CfnManagedPolicy(s, 'Policy', { policyDocument: new iam.PolicyDocument({ statements: [statement()] }), roles: names.valueAsList });
});
// a partly movable list (an imported role by name) stays whole; a role that a remaining policy attaches gets no
// other policy either (the role's managed_policy_arns would otherwise read back the remaining one on every plan)
run('partial', app => {
  const s = new cdk.Stack(app, 'P');
  const own = lambdaRole(s, 'Own');
  new iam.ManagedPolicy(s, 'Mixed', { statements: [statement()], roles: [own, iam.Role.fromRoleName(s, 'Imported', 'existing-role')] });
  new iam.ManagedPolicy(s, 'Clean', { statements: [statement()], roles: [own] });
  const other = lambdaRole(s, 'Other');
  new iam.ManagedPolicy(s, 'Free', { statements: [statement()], roles: [other] });
});
// a retained policy keeps lifecycle.destroy = false next to create_before_destroy
run('retained-policy', app => {
  const s = new cdk.Stack(app, 'P');
  const policy = new iam.ManagedPolicy(s, 'Policy', { statements: [statement()], roles: [lambdaRole(s, 'Role')] });
  (policy.node.defaultChild as cdk.CfnResource).applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
});
// the role's ManagedPolicyArns is one token: the policy cannot be appended, so its list stays
run('arns-token', app => {
  const s = new cdk.Stack(app, 'P');
  const arns = new cdk.CfnParameter(s, 'Arns', { type: 'CommaDelimitedList' });
  const role = new iam.CfnRole(s, 'Role', { assumeRolePolicyDocument: {}, managedPolicyArns: arns.valueAsList });
  new iam.ManagedPolicy(s, 'Policy', { statements: [statement()], roles: [iam.Role.fromRoleName(s, 'R', role.ref)] });
});
