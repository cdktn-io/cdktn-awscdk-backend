/**
 * Round-3 probes (one case per finding of an independent review).
 * Each case states what must hold and checks it before the golden comparison. The bridge before
 * the repair failed all but two (evidence/round3/probes-round3.before.txt).
 *
 * - qualifier-*: the bootstrap qualifier and asset prefixes as DefaultStackSynthesizer derives them. Each app is
 *   synthesized with stock aws-cdk too; the asset manifests (`files` and `dockerImages`, without assumeRole* and the
 *   destination-key suffix, without the template entry) and the bucket/repository/key text in the resources must equal.
 * - policy-*: UpdatePolicy values given as tokens or Fn::If (decided at synth, or a clear error).
 * - sched-*: scheduled actions that name the group by literal, from a nested stack, from another stack.
 * - trigger-*, mixed-*: the replacement trigger holds identities, not values; MixedInstancesPolicy is a recorded loss.
 * `validate-round3.sh` runs terraform/tofu validate on every case that synthesizes.
 */
import * as assert from 'assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { isDeepStrictEqual } from 'util';
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as s3assets from 'aws-cdk-lib/aws-s3-assets';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as elasticache from 'aws-cdk-lib/aws-elasticache';
import type { Construct } from 'constructs';
import { probeSet, readTf, srcDir } from './test/semantic/harness';
import { classify, classifyError, isMessage } from './test/semantic/messages';
const { probe, outRoot } = probeSet('round3');
const bridge = require(`./${srcDir}`);

const CTX = { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' }, 'availability-zones:account=111111111111:region=us-east-1': ['us-east-1a', 'us-east-1b'] };
const QUALIFIER = '@aws-cdk/core:bootstrapQualifier';
const PINS = '@cdktn/bridge:parameterValues';
const LT_FLAG = { '@aws-cdk/aws-autoscaling:generateLaunchTemplateInsteadOfLaunchConfig': true };
const IMAGE_DIR = path.join(__dirname, 'apps', 'docker-image');
const HASH = /[0-9a-f]{64}/g;
const h = (s: string) => s.replace(HASH, '<hash>');
const masked = (v: unknown) => JSON.parse(h(JSON.stringify(v)));
const DIFFERING = ['assumeRoleArn', 'assumeRoleExternalId', 'assumeRoleAdditionalOptions'];

type Build = (app: cdk.App, stock: boolean) => cdk.Stack[];
interface Out { error?: Error; tf: Record<string, any>; reports: Record<string, any>; dir: string }

function synth(name: string, build: Build, opts: { context?: Record<string, any>; bridgeOpts?: Record<string, any>; stock?: boolean } = {}): Out {
  const dir = path.join(outRoot, opts.stock ? `${name}.cfn` : name);
  fs.rmSync(dir, { recursive: true, force: true });
  const context = { ...CTX, ...opts.context };
  const app = opts.stock ? new cdk.App({ outdir: dir, context })
    : new cdk.App({ outdir: dir, context, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1', ...opts.bridgeOpts }) });
  const out: Out = { tf: {}, reports: {}, dir };
  try {
    const stacks = build(app, !!opts.stock);
    app.synth();
    if (!opts.stock) {
      // a Stage's stacks are in its nested assembly (assembly-<stage>/terraform/stacks)
      for (const d of [dir, ...fs.readdirSync(dir).filter(f => f.startsWith('assembly-')).map(f => path.join(dir, f))]) {
        const st = path.join(d, 'terraform', 'stacks');
        if (!fs.existsSync(st)) { continue; }
        for (const s of fs.readdirSync(st)) { out.tf[s] = readTf(path.join(st, s, 'cdk.tf.json')); }
      }
      // nested stacks report separately (their losses are theirs)
      for (const s of stacks) { for (const n of [s, ...s.node.findAll().filter(c => c instanceof cdk.NestedStack)] as cdk.Stack[]) { out.reports[n.node.path] = bridge.reportFor(n); } }
    }
  } catch (e: any) { out.error = e; }
  return out;
}

/** a case: what must hold, and the evidence the golden records; a refusal is recorded as one */
function check(name: string, run: () => { ok: boolean; evidence: unknown; error?: Error }) {
  probe(name, () => {
    const { ok, evidence, error } = run();
    if (!ok) { throw new assert.AssertionError({ message: `${name} does not hold: ${error ? error.message : JSON.stringify(evidence)}` }); }
    if (error) { throw error; }
    return evidence;
  });
}
/** the app was refused with this message */
const refused = (o: Out, category: string, names: Record<string, unknown>) => !!o.error && isMessage(classifyError(o.error.message), category, names);

// ---------------------------------------------------------------- 1. bootstrap qualifier and asset prefixes

/** `files` and `dockerImages` of every asset manifest, compared fields only */
function manifests(dir: string, rel = '') {
  const out: Record<string, any> = {};
  if (!fs.existsSync(dir)) { return out; }
  for (const f of fs.readdirSync(dir).filter(x => x.startsWith('assembly-'))) { Object.assign(out, manifests(path.join(dir, f), `${rel}${f}/`)); }
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.assets.json')).sort()) {
    const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const strip = (sec: any) => Object.fromEntries(Object.entries<any>(sec ?? {}).filter(([, e]) => !/\.template\.json$/.test(e.source?.path ?? '')).map(([id, e]) => [id, {
      ...e, destinations: Object.fromEntries(Object.entries<any>(e.destinations).map(([k, d]) => [k.replace(/-[0-9a-f]{8}$/, ''), Object.fromEntries(Object.entries(d).filter(([x]) => !DIFFERING.includes(x)))])),
    }]));
    out[rel + f] = { files: strip(m.files), dockerImages: strip(m.dockerImages) };
  }
  return out;
}
/** every bucket / repository / object-key text the resources receive (CFN: Fn::Sub bodies and literals; Terraform: strings) */
function assetRefs(node: any, out = new Set<string>()): Set<string> {
  const RE = /cdk-[a-z0-9]+-(assets|container-assets)|[0-9a-f]{64}\.(zip|json)|dkr\.ecr/;
  if (typeof node === 'string') { if (RE.test(node)) { for (const m of node.match(/[A-Za-z0-9${}:.\-/]*(cdk-[a-z0-9]+-(container-)?assets[A-Za-z0-9${}:.\-]*|[A-Za-z0-9${}:.\-/]*[0-9a-f]{64}\.(zip|json))/g) ?? []) { out.add(h(m.replace(/\$\$\{/g, '${'))); } } return out; }
  if (Array.isArray(node)) { node.forEach(n => assetRefs(n, out)); return out; }
  if (node && typeof node === 'object') { for (const v of Object.values(node)) { assetRefs(v, out); } }
  return out;
}
/** `build` gives stock its DefaultStackSynthesizer props itself when the bridge gets options (case 1c) */
function qualifierCase(name: string, build: Build, opts: { context?: Record<string, any>; bridgeOpts?: Record<string, any>; expectText: RegExp }) {
  check(name, () => {
    const s = synth(name, build, { context: opts.context, stock: true });
    const b = synth(name, build, { context: opts.context, bridgeOpts: opts.bridgeOpts });
    if (s.error || b.error) { return { ok: false, evidence: { stock: s.error?.message ?? 'OK', bridge: b.error?.message ?? 'OK' } }; }
    const sm = manifests(s.dir), bm = manifests(b.dir);
    // stock's templates (a Stage's in its assembly); a nested stack's TemplateURL is stock-only (the bridge flattens nested stacks)
    const sref = new Set<string>();
    for (const d of [s.dir, ...fs.readdirSync(s.dir).filter(f => f.startsWith('assembly-')).map(f => path.join(s.dir, f))]) {
      for (const f of fs.readdirSync(d).filter(x => x.endsWith('.template.json'))) { assetRefs(JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')), sref); }
    }
    for (const r of [...sref]) { if (/\.json$/.test(r)) { sref.delete(r); } }
    const bref = new Set<string>(); for (const t of Object.values(b.tf)) { assetRefs(t, bref); }
    const manifestEqual = isDeepStrictEqual(masked(sm), masked(bm));
    const refsEqual = JSON.stringify([...sref].sort()) === JSON.stringify([...bref].sort());
    const dests = Object.values(bm).flatMap((m: any) => [...Object.values<any>(m.files), ...Object.values<any>(m.dockerImages)].flatMap(e => Object.values<any>(e.destinations).map(d => h(`${d.bucketName ?? d.repositoryName}/${d.objectKey ?? d.imageTag}`))));
    const textOk = dests.length > 0 && dests.every(d => opts.expectText.test(d));
    return { ok: manifestEqual && refsEqual && textOk, evidence: { manifest: manifestEqual ? 'stock' : { bridge: masked(bm), stock: masked(sm) }, refs: refsEqual ? [...bref].sort() : { bridge: [...bref].sort(), stock: [...sref].sort() }, destinations: dests } };
  });
}
const imageFn = (s: Construct, id = 'Fn') => new lambda.DockerImageFunction(s, id, { code: lambda.DockerImageCode.fromImageAsset(IMAGE_DIR) });
const fileAsset = (s: Construct, id = 'File') => { const a = new s3assets.Asset(s, id, { path: path.join(IMAGE_DIR, 'Dockerfile') }); new ssm.StringParameter(s, `${id}Key`, { stringValue: `${a.s3BucketName}/${a.s3ObjectKey}` }); return a; };

// 1a. the qualifier from context (cdk.json), an image and a file asset: stock writes cdk-myq12345-* in the manifest and the resources
qualifierCase('qualifier-context', app => { const s = new cdk.Stack(app, 'P'); imageFn(s); fileAsset(s); return [s]; },
  { context: { [QUALIFIER]: 'myq12345' }, expectText: /cdk-myq12345-/ });
// 1b. the same with a concrete env (account/region specialized into the names) and a nested stack's assets (the root's manifest)
qualifierCase('qualifier-context-env-nested', app => {
  const s = new cdk.Stack(app, 'P', { env: { account: '111111111111', region: 'us-east-1' } });
  const n = new cdk.NestedStack(s, 'Child'); imageFn(n); fileAsset(n);
  return [s];
}, { context: { [QUALIFIER]: 'myq12345' }, expectText: /cdk-myq12345-[a-z-]*111111111111-us-east-1/ });
// 1c. the bridge option qualifier wins over the context, as DefaultStackSynthesizer({ qualifier }) does; prefixes with placeholders are specialized
{
  const opts = { qualifier: 'opt12345', bucketPrefix: '${Qualifier}/files/', dockerTagPrefix: '${AWS::AccountId}-' };
  const build: Build = (app, stock) => {
    const s = new cdk.Stack(app, 'P', { env: { account: '222222222222', region: 'us-east-1' }, ...(stock ? { synthesizer: new cdk.DefaultStackSynthesizer(opts) } : {}) });
    imageFn(s); fileAsset(s); return [s];
  };
  qualifierCase('qualifier-option-over-context-prefixes', build, { context: { [QUALIFIER]: 'ctx12345' }, bridgeOpts: opts, expectText: /^cdk-opt12345-(assets-222222222222-us-east-1\/opt12345\/files\/|container-assets-222222222222-us-east-1\/222222222222-)/ });
}
// 1d. a Stage: the qualifier from the Stage's context reaches its stacks (tryGetContext walks up the tree, as stock)
qualifierCase('qualifier-stage-context', app => {
  const st = new cdk.Stage(app, 'Prod'); st.node.setContext(QUALIFIER, 'stg12345');
  const s = new cdk.Stack(st, 'S'); imageFn(s); fileAsset(s); return [s];
}, { expectText: /cdk-stg12345-/ });

// ---------------------------------------------------------------- 2. policy values as tokens / Fn::If

const vpcOf = (s: Construct) => new ec2.Vpc(s, 'Vpc', { maxAzs: 2, natGateways: 0, subnetConfiguration: [{ name: 'pub', subnetType: ec2.SubnetType.PUBLIC }] });
const asgOf = (s: Construct, props: Partial<autoscaling.AutoScalingGroupProps> = {}) => new autoscaling.AutoScalingGroup(s, 'Asg', {
  vpc: vpcOf(s), instanceType: new ec2.InstanceType('t3.micro'), machineImage: ec2.MachineImage.genericLinux({ 'us-east-1': 'ami-12345678' }), ...props,
});
const cfnOf = (asg: autoscaling.AutoScalingGroup) => asg.node.defaultChild as cdk.CfnResource;
/** the lifecycle of every resource in a Terraform JSON */
function lifecycles(t: any) {
  const out: Record<string, any> = {};
  for (const [type, byName] of Object.entries<any>(t?.resource ?? {})) { for (const [n, r] of Object.entries<any>(byName)) { if (r.lifecycle) { out[`${type}.${n}`] = r.lifecycle; } } }
  return out;
}
const asgLc = (o: Out, stack = 'P') => Object.entries(lifecycles(o.tf[stack])).filter(([k]) => k.startsWith('awscc_autoscaling_auto_scaling_group.')).map(([, v]) => v)[0] as any;
const replaces = (o: Out, stack = 'P') => !!asgLc(o, stack)?.replace_triggered_by;
const ignoresSizes = (o: Out, stack = 'P') => JSON.stringify([...asgLc(o, stack)?.ignore_changes ?? []].sort()) === '["desired_capacity","max_size","min_size"]';
/** the losses and warnings of one category, with these names */
const reported = (o: Out, category: string, names: Record<string, unknown> = {}) => Object.values<any>(o.reports).flatMap(r => [...r.losses, ...r.warnings]).map(classify).filter(m => isMessage(m, category, names));
/** every loss and warning on update policies and scheduled actions */
const policyReport = (o: Out) => Object.values<any>(o.reports).flatMap(r => [...r.losses, ...r.warnings]).filter((l: string) => /UpdatePolicy|ScheduledAction/.test(l));
const policyCase = (name: string, build: (s: cdk.Stack) => void, pass: (o: Out) => boolean, context: Record<string, any> = {}) => {
  check(name, () => {
    const o = synth(name, app => { const s = new cdk.Stack(app, 'P'); build(s); return [s]; }, { context });
    return { ok: pass(o), error: o.error, evidence: { asg: asgLc(o) ?? null, losses: policyReport(o) } };
  });
};
const replaceParam = (s: cdk.Stack, value: any = undefined) => {
  const asg = asgOf(s);
  const v = value ?? new cdk.CfnParameter(s, 'Replace', { type: 'String', default: 'true' }).valueAsString;
  cfnOf(asg).addOverride('UpdatePolicy.AutoScalingReplacingUpdate.WillReplace', v);
};

// 2a. WillReplace from a parameter that is not pinned: an error naming the parameter (it was silently ignored)
policyCase('policy-willreplace-param', s => replaceParam(s), o => refused(o, 'policy-deploy-time', { policy: 'UpdatePolicy.AutoScalingReplacingUpdate.WillReplace', inputs: ['parameter Replace'] }));
// 2b. the same parameter pinned at synth: the group is replaced on the trigger
policyCase('policy-willreplace-param-pinned', s => replaceParam(s), o => !o.error && replaces(o), { [PINS]: { Replace: 'true' } });
// 2c. pinned to "false": no replacing update (and no error)
policyCase('policy-willreplace-param-pinned-false', s => replaceParam(s), o => !o.error && !replaces(o), { [PINS]: { Replace: 'false' } });
// 2d. the text "True" (CloudFormation booleans are case-insensitive text): replaced; "yes": a clear error
policyCase('policy-willreplace-text-True', s => replaceParam(s, 'True'), o => !o.error && replaces(o));
policyCase('policy-willreplace-text-yes', s => replaceParam(s, 'yes'), o => refused(o, 'policy-not-boolean', { policy: 'UpdatePolicy.AutoScalingReplacingUpdate.WillReplace', value: '"yes"' }));
// 2e. inside a nested stack, from the nested parameter's Default (known at synth): replaced
policyCase('policy-willreplace-nested-default', s => {
  const n = new cdk.NestedStack(s, 'N');
  const asg = asgOf(n);
  cfnOf(asg).addOverride('UpdatePolicy.AutoScalingReplacingUpdate.WillReplace', new cdk.CfnParameter(n, 'Replace', { type: 'String', default: 'true' }).valueAsString);
}, o => !o.error && Object.entries(lifecycles(o.tf.P)).some(([k, v]: [string, any]) => k.startsWith('awscc_autoscaling_auto_scaling_group.') && v.replace_triggered_by));
// 2f. IgnoreUnmodifiedGroupSizeProperties from a pinned parameter "false", with a scheduled action: no ignore_changes
policyCase('policy-ignore-sizes-pinned-false', s => {
  const asg = asgOf(s);
  cfnOf(asg).addOverride('UpdatePolicy.AutoScalingScheduledAction.IgnoreUnmodifiedGroupSizeProperties', new cdk.CfnParameter(s, 'Keep', { type: 'String', default: 'true' }).valueAsString);
  asg.scaleOnSchedule('Night', { schedule: autoscaling.Schedule.cron({ hour: '20', minute: '0' }), desiredCapacity: 0 });
}, o => !o.error && !ignoresSizes(o), { [PINS]: { Keep: 'false' } });
// 2g. Fn::If around the whole UpdatePolicy (cfnOptions; aws-cdk capitalizes the carrier's keys), condition true at synth
policyCase('policy-fnif-whole-cfnoptions-true', s => {
  const asg = asgOf(s);
  const c = new cdk.CfnCondition(s, 'IsProd', { expression: cdk.Fn.conditionEquals('prod', 'prod') });
  cfnOf(asg).cfnOptions.updatePolicy = cdk.Fn.conditionIf(c.logicalId, { AutoScalingReplacingUpdate: { WillReplace: true } }, cdk.Aws.NO_VALUE) as any;
}, o => !o.error && replaces(o));
// 2h. the same, condition false at synth: AWS::NoValue, no policy at all
policyCase('policy-fnif-whole-cfnoptions-false', s => {
  const asg = asgOf(s);
  const c = new cdk.CfnCondition(s, 'IsProd', { expression: cdk.Fn.conditionEquals('prod', 'dev') });
  cfnOf(asg).cfnOptions.updatePolicy = cdk.Fn.conditionIf(c.logicalId, { AutoScalingRollingUpdate: { MaxBatchSize: 1 } }, cdk.Aws.NO_VALUE) as any;
}, o => !o.error && !asgLc(o));
// 2i. Fn::If around the whole UpdatePolicy through addOverride (deep-merged beside the L2's own policy keys, RFC C6)
policyCase('policy-fnif-whole-override', s => {
  const asg = asgOf(s);
  const c = new cdk.CfnCondition(s, 'IsProd', { expression: cdk.Fn.conditionEquals('prod', 'prod') });
  cfnOf(asg).addOverride('UpdatePolicy', cdk.Fn.conditionIf(c.logicalId, { AutoScalingReplacingUpdate: { WillReplace: true } }, cdk.Aws.NO_VALUE));
}, o => !o.error && replaces(o));
// 2j. Fn::If on an unsupported member, false at synth: the member is absent (no "RollingUpdate not supported")
policyCase('policy-fnif-member-false', s => {
  const asg = asgOf(s);
  const c = new cdk.CfnCondition(s, 'IsProd', { expression: cdk.Fn.conditionEquals('prod', 'dev') });
  cfnOf(asg).addOverride('UpdatePolicy.AutoScalingRollingUpdate', cdk.Fn.conditionIf(c.logicalId, { MaxBatchSize: 1 }, cdk.Aws.NO_VALUE));
}, o => !o.error);
// 2k. Fn::If on WillReplace over a deploy-time condition: an error naming the condition's input
policyCase('policy-fnif-flag-deploy-time', s => {
  const asg = asgOf(s);
  const p = new cdk.CfnParameter(s, 'Env', { type: 'String', default: 'prod' });
  const c = new cdk.CfnCondition(s, 'IsProd', { expression: cdk.Fn.conditionEquals(p.valueAsString, 'prod') });
  cfnOf(asg).addOverride('UpdatePolicy.AutoScalingReplacingUpdate.WillReplace', cdk.Fn.conditionIf(c.logicalId, true, false));
}, o => refused(o, 'policy-deploy-time', { policy: 'UpdatePolicy.AutoScalingReplacingUpdate.WillReplace', inputs: ['parameter Env via condition IsProd'] }));
// 2l. a whole UpdatePolicy Fn::If over a deploy-time condition: an error (not the internal carrier key)
policyCase('policy-fnif-whole-deploy-time', s => {
  const asg = asgOf(s);
  const p = new cdk.CfnParameter(s, 'Env', { type: 'String', default: 'prod' });
  const c = new cdk.CfnCondition(s, 'IsProd', { expression: cdk.Fn.conditionEquals(p.valueAsString, 'prod') });
  cfnOf(asg).cfnOptions.updatePolicy = cdk.Fn.conditionIf(c.logicalId, { AutoScalingReplacingUpdate: { WillReplace: true } }, cdk.Aws.NO_VALUE) as any;
}, o => refused(o, 'policy-deploy-time', { policy: 'UpdatePolicy', inputs: ['parameter Env via condition IsProd'] }) && !/Fn::Tf/.test(o.error!.message));
// 2m. UseOnlineResharding from a parameter (default true, not pinned): the loss says deploy-time, not "absent or false"
policyCase('policy-resharding-param', s => {
  const p = new cdk.CfnParameter(s, 'Online', { type: 'String', default: 'true' });
  const rg = new elasticache.CfnReplicationGroup(s, 'Rg', { replicationGroupDescription: 'x', cacheNodeType: 'cache.t3.micro', engine: 'redis', numNodeGroups: 2 });
  rg.cfnOptions.updatePolicy = { useOnlineResharding: p.valueAsString as any };
}, o => !o.error && reported(o, 'in-place-instead-of-replace', { policy: 'UpdatePolicy.UseOnlineResharding', inputs: ['parameter Online'] }).length === 1);

// ---------------------------------------------------------------- 3. scheduled actions the group did not find

const night = { recurrence: '0 20 * * *', desiredCapacity: 0 };
const schedCase = (name: string, build: (app: cdk.App) => cdk.Stack[], groupStack: string, pass: (o: Out) => boolean) => {
  check(name, () => {
    const o = synth(name, build);
    return { ok: !o.error && ignoresSizes(o, groupStack) && pass(o), error: o.error, evidence: { asg: asgLc(o, groupStack) ?? null, losses: policyReport(o) } };
  });
};
// 3a. the action names the group by its literal name
schedCase('sched-by-literal-name', app => {
  const s = new cdk.Stack(app, 'P'); asgOf(s, { autoScalingGroupName: 'web-asg' });
  new autoscaling.CfnScheduledAction(s, 'Night', { autoScalingGroupName: 'web-asg', ...night });
  return [s];
}, 'P', o => reported(o, 'sizes-ignored', { action: 'Night' }).length === 1);
// 3b. the action is in a flattened nested stack (the parent's group reaches it as a nested parameter)
schedCase('sched-in-nested-stack', app => {
  const s = new cdk.Stack(app, 'P'); const asg = asgOf(s);
  new autoscaling.CfnScheduledAction(new cdk.NestedStack(s, 'N'), 'Night', { autoScalingGroupName: asg.autoScalingGroupName, ...night });
  return [s];
}, 'P', o => reported(o, 'sizes-ignored', { action: 'Night (nested stack P/N)' }).length === 1);
// 3c. the group is in a nested stack, the action in the parent (through the nested stack's output)
schedCase('sched-group-in-nested-stack', app => {
  const s = new cdk.Stack(app, 'P'); const asg = asgOf(new cdk.NestedStack(s, 'N'));
  new autoscaling.CfnScheduledAction(s, 'Night', { autoScalingGroupName: asg.autoScalingGroupName, ...night });
  return [s];
}, 'P', o => reported(o, 'sizes-ignored', { action: 'Night (stack P)' }).length === 1);
// 3d. the action is in another stack (a cross-stack reference): ignore_changes and the loss on the group's stack, a warning on the action's
schedCase('sched-in-other-stack', app => {
  const env = { account: '111111111111', region: 'us-east-1' };
  const a = new cdk.Stack(app, 'A', { env }); const asg = asgOf(a);
  const b = new cdk.Stack(app, 'B', { env });
  new autoscaling.CfnScheduledAction(b, 'Night', { autoScalingGroupName: asg.autoScalingGroupName, ...night });
  return [a, b];
}, 'A', o => reported(o, 'sizes-ignored', { action: 'Night (stack B)' }).length === 1 && o.reports.B.warnings.some((w: string) => isMessage(classify(w), 'scheduled-action-elsewhere', { action: 'Night' })));

// ---------------------------------------------------------------- 4/5. the replacement trigger

const triggerOf = (o: Out) => Object.values<any>(o.tf.P?.resource?.terraform_data ?? {})[0]?.input;
// 4a. a launch template group (feature flag): the trigger names the template and other resources by `id`, never by
//     launch_template_data (whose unknowns at plan replaced the group even when they resolved unchanged)
check('trigger-identities', () => {
  const o = synth('trigger-identities', app => {
    const s = new cdk.Stack(app, 'P');
    const asg = asgOf(s, { updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() });
    const cr = new cdk.CustomResource(s, 'Seed', { serviceToken: 'arn:aws:lambda:us-east-1:111111111111:function:seed', properties: { Gen: '1' } });
    asg.addUserData(`echo ${cr.getAttString('Value')}`);
    return [s];
  }, { context: LT_FLAG });
  const t = JSON.stringify(triggerOf(o) ?? null);
  return { ok: !o.error && /awscc_ec2_launch_template\.\w+\.id/.test(t) && !/launch_template_data/.test(t) && /Custom::AWSCDK-[^"]*Seed|AWS::CloudFormation::CustomResource Seed/.test(t) && !/cfncompat_custom_resource\./.test(t),
    error: o.error, evidence: triggerOf(o) };
});
// 5. MixedInstancesPolicy: the trigger cannot see the policy's launch template; the report says so
check('mixed-instances-loss', () => {
  const o = synth('mixed-instances-loss', app => {
    const s = new cdk.Stack(app, 'P'); const vpc = vpcOf(s);
    const lt = new ec2.LaunchTemplate(s, 'Lt', { machineImage: ec2.MachineImage.genericLinux({ 'us-east-1': 'ami-12345678' }), instanceType: new ec2.InstanceType('t3.micro') });
    new autoscaling.AutoScalingGroup(s, 'Asg', { vpc, mixedInstancesPolicy: { launchTemplate: lt, launchTemplateOverrides: [{ instanceType: new ec2.InstanceType('t3.small') }] }, updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() });
    return [s];
  });
  return { ok: !o.error && reported(o, 'mixed-instances-not-a-trigger').length === 1, error: o.error, evidence: reported(o, 'mixed-instances-not-a-trigger') };
});

// ---------------------------------------------------------------- 6. a synthesizer region option is a fallback

const providerRegions = (o: Out, stack: string) => Object.values<any>(o.tf[stack]?.provider ?? {}).flat().map((p: any) => p.region);
// 6a. the option ('us-east-1' in synth) must not override a stack whose env.region is concrete (as CloudFormation: the
//     stack's own region wins); an env-agnostic stack still takes the option; the ignored option is a warning
check('region-option-fallback', () => {
  const o = synth('region-option-fallback', app => {
    const a = new cdk.Stack(app, 'P', { env: { account: '111111111111', region: 'us-east-1' } });
    const b = new cdk.Stack(app, 'C', { env: { account: '111111111111', region: 'us-east-2' } });
    const c = new cdk.Stack(app, 'Agnostic');
    for (const s of [a, b, c]) { new ssm.StringParameter(s, 'Param', { stringValue: 'v' }); }
    return [a, b, c];
  });
  const r = { P: providerRegions(o, 'P'), C: providerRegions(o, 'C'), Agnostic: providerRegions(o, 'Agnostic') };
  const warned = (o.reports.C?.warnings ?? []).some((w: string) => isMessage(classify(w), 'region-option-ignored', { option: 'us-east-1', region: 'us-east-2' }));
  return { ok: !o.error && r.C.length > 0 && r.C.every(x => x === 'us-east-2') && r.P.every(x => x === 'us-east-1') && r.Agnostic.every(x => x === 'us-east-1') && warned,
    error: o.error, evidence: { ...r, warnings: o.reports.C?.warnings } };
});
