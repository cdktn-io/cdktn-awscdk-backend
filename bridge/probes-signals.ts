/**
 * Signal probes (cfncompat RFC 008: signals.ts, StackBridge.prepareSignals).
 * Each case builds a tiny app, synthesizes it and prints the expected outcome, then OK/ERROR plus what it checks: the
 * cfncompat_wait_condition_handle / cfncompat_wait_condition resources, the rewritten user data, the depends_on that wait
 * for a signal, outputs, the cfncompat pin, the signal losses and warnings and the measured user-data bytes. The
 * outcome each case states is checked besides the golden. `validate-signals.sh` validates every case that synthesizes.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as autoscaling from 'aws-cdk-lib/aws-autoscaling';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { probeSet, readTf, srcDir } from './test/semantic/harness';
const { probe, outRoot } = probeSet('signals');
const bridge = require(`./${srcDir}`);

const DROP = '@cdktn/bridge:dropUnsupportedPolicies';
const LT = { '@aws-cdk/aws-autoscaling:generateLaunchTemplateInsteadOfLaunchConfig': true };
const SIGNAL_TEXT = /Signal|signal|Metadata|WaitCondition|cfncompat_signals|user data|UpdatePolicy|cfn-init|cfn-signal/;

function run(name: string, expect: 'OK' | 'ERROR', build: (s: cdk.Stack, app: cdk.App) => void, context: Record<string, any> = {}, backend: Record<string, any> = {}): void {
  probe(name, () => {
    const outdir = path.join(outRoot, name);
    return show(outdir, reportOf(outdir, build, context, backend));
  }, { expect });
}
/** synthesizes the app; the merged report */
function reportOf(outdir: string, build: (s: cdk.Stack, app: cdk.App) => void, context: Record<string, any> = {}, backend: Record<string, any> = {}): any {
  fs.rmSync(outdir, { recursive: true, force: true });
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1', ...backend }), context: { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' }, ...context } });
  const s = new cdk.Stack(app, 'P');
  build(s, app);
  app.synth();
  return merged(s);
}

/** the root stack's report with its flattened nested stacks' losses, warnings and user-data sizes (keys `<nested lid path>/<lid>`) */
function merged(root: cdk.Stack): any {
  const r = bridge.reportFor(root);
  const out = { ...r, losses: [...r.losses], warnings: [...r.warnings], userDataBytes: r.userDataBytes && { ...r.userDataBytes }, userDataUnknown: r.userDataUnknown && { ...r.userDataUnknown } };
  for (const n of root.node.findAll().filter(c => c !== root && cdk.Stack.isStack(c)) as cdk.Stack[]) {
    const nr = bridge.reportFor(n);
    const at = n.node.path.slice(root.node.path.length + 1);
    out.losses.push(...nr.losses.map((l: string) => `${at}: ${l}`));
    out.warnings.push(...nr.warnings.map((w: string) => `${at}: ${w}`));
    for (const k of ['userDataBytes', 'userDataUnknown']) {
      for (const [lid, v] of Object.entries<number>(nr[k] ?? {})) { (out[k] ??= {})[`${at}/${lid}`] = v; }
    }
  }
  return out;
}

/** the signal-relevant parts of the Terraform JSON */
function show(outdir: string, report: any) {
  const t = readTf(path.join(outdir, 'terraform', 'stacks', 'P', 'cdk.tf.json'));
  const strip = (r: any) => Object.fromEntries(Object.entries<any>(r).filter(([k]) => k !== '//'));
  const out: any = {};
  for (const type of ['cfncompat_wait_condition_handle', 'cfncompat_wait_condition', 'cfncompat_autoscaling_update_policy']) {
    if (t.resource?.[type]) { out[type] = Object.fromEntries(Object.entries<any>(t.resource[type]).map(([n, r]) => [n, strip(r)])); }
  }
  if (t.resource?.awscc_s3_bucket?.cfncompat_signals) { out.bucket = strip(t.resource.awscc_s3_bucket.cfncompat_signals); }
  const userData: Record<string, string> = {};
  const waits: Record<string, string[]> = {};
  for (const [type, byName] of Object.entries<any>(t.resource ?? {})) {
    for (const [n, r] of Object.entries<any>(byName)) {
      const ud = r.user_data ?? r.launch_template_data?.user_data;
      if (typeof ud === 'string' && /cfn-(signal|init)/.test(ud)) { userData[`${type}.${n}`] = ud; }
      const deps = (r.depends_on ?? []).filter((d: string) => d.startsWith('cfncompat_'));
      if (deps.length) { waits[`${type}.${n}`] = deps; }
    }
  }
  for (const [n, o] of Object.entries<any>(t.output ?? {})) { if (o.depends_on || o.sensitive) { waits[`output.${n}`] = [...(o.depends_on ?? []), ...(o.sensitive ? ['sensitive'] : [])]; } }
  if (Object.keys(userData).length) { out.userData = userData; }
  if (Object.keys(waits).length) { out.waits = waits; }
  const pin = t.terraform?.required_providers?.cfncompat?.version;
  if (pin !== '0.4.0') { out.cfncompatPin = pin; }
  if (report.userDataBytes) { out.userDataBytes = report.userDataBytes; }
  if (report.userDataUnknown) { out.userDataUnknown = report.userDataUnknown; }
  out.losses = report.losses.filter((l: string) => SIGNAL_TEXT.test(l) && !/^\S+ (DeletionPolicy|UpdateReplacePolicy)=/.test(l));
  const warnings = report.warnings.filter((w: string) => SIGNAL_TEXT.test(w));
  if (warnings.length) { out.warnings = warnings; }
  return out;
}

const vpcOf = (s: cdk.Stack) => new ec2.Vpc(s, 'Vpc', { maxAzs: 1, natGateways: 0, subnetConfiguration: [{ name: 'pub', subnetType: ec2.SubnetType.PUBLIC }] });
const al2023 = () => ec2.MachineImage.latestAmazonLinux2023();
const windows = () => ec2.MachineImage.latestWindows(ec2.WindowsVersion.WINDOWS_SERVER_2022_ENGLISH_FULL_BASE);
const t3 = new ec2.InstanceType('t3.micro');
const initOf = (content = 'hello ${x} <&>') => ec2.CloudFormationInit.fromElements(ec2.InitFile.fromString('/etc/x', content), ec2.InitCommand.shellCommand('echo hi'));
const instance = (s: cdk.Stack, props: Partial<ec2.InstanceProps> = {}, vpc = vpcOf(s)) => new ec2.Instance(s, 'Web', { vpc, instanceType: t3, machineImage: al2023(), ...props });
const asgOf = (s: cdk.Stack, props: Partial<autoscaling.AutoScalingGroupProps> = {}, vpc = vpcOf(s), id = 'Asg') => new autoscaling.AutoScalingGroup(s, id, { vpc, instanceType: t3, machineImage: al2023(), ...props });
const cfn = (c: any) => c.node.defaultChild as cdk.CfnResource;

// ---- mappings: CreationPolicy.ResourceSignal on an instance (CloudFormationInit, the 6 corpus instance apps' shape)
run('instance-init', 'OK', s => { instance(s, { init: initOf() }); }); // handle + wait + versioned bucket, cfn-init file mode, cfn-signal URL form, pin 0.4.0
run('instance-init-options', 'OK', s => { // includeUrl, includeRole (dropped), ignoreFailures (-e 0 kept), configSets, no log, no fingerprint
  instance(s, { init: initOf(), initOptions: { includeUrl: true, includeRole: true, ignoreFailures: true, configSets: ['default'], printLog: false, embedFingerprint: false } });
});
run('instance-init-hours-timeout', 'OK', s => { instance(s, { init: initOf(), resourceSignalTimeout: cdk.Duration.minutes(85) }); }); // stock CDK: PT1H25M (init's 5 min is a maximum, not a sum, without the sum flag) -> 5100
run('instance-signal-on-exit', 'OK', s => { // UserData.addSignalOnExitCommand: `|| echo ...` and the trap are kept
  const i = instance(s, { resourceSignalTimeout: cdk.Duration.minutes(10) });
  i.userData.addSignalOnExitCommand(i);
  i.userData.addCommands('yum install -y httpd');
});
run('instance-generation-launch-template', 'OK', s => { instance(s, { init: initOf(), requireImdsv2: true }); }); // createOnly LaunchTemplate (metadata options only) is in the generation
run('instance-dependents-wait', 'OK', s => { // a Ref, a DependsOn and an output wait for the signals; the instance's own inputs (role, policy, subnet) do not
  const i = instance(s, { init: initOf() });
  new ssm.StringParameter(s, 'Ip', { stringValue: i.instancePrivateIp });
  new s3.Bucket(s, 'After').node.addDependency(i);
  new cdk.CfnOutput(s, 'InstanceId', { value: i.instanceId });
});
run('instance-inert-iam-grant', 'OK', s => { // CDK's cloudformation:DescribeStackResource/SignalResource grant on AWS::StackId stays (inert, left in place by design)
  const i = instance(s, { init: initOf() });
  i.role.addToPrincipalPolicy(new iam.PolicyStatement({ actions: ['cloudformation:SignalResource'], resources: [cdk.Aws.STACK_ID] }));
});
run('nested-instance-init', 'OK', s => { // a flattened nested stack: prefixed names, the bucket in the root module
  const n = new cdk.NestedStack(s, 'Inner');
  instance(n, { init: initOf(), machineImage: ec2.MachineImage.genericLinux({ 'us-east-1': 'ami-12345678' }) });
});

// ---- mappings: Auto Scaling groups
// CDK gives a group with `init` a rollingUpdate() default, which with `signals` sets WaitOnResourceSignals: out of scope (next stage), refused as before
run('asg-init-default-rolling', 'ERROR', s => { asgOf(s, { init: initOf(), signals: autoscaling.Signals.waitForAll({ timeout: cdk.Duration.minutes(10) }) }); });
run('asg-init-launch-config', 'OK', s => { // init + Signals.waitForAll({ minSuccessPercentage }) + a replacing update: launch configuration user data, the percentage passed through
  asgOf(s, { init: initOf(), signals: autoscaling.Signals.waitForAll({ timeout: cdk.Duration.minutes(10), minSuccessPercentage: 50 }), desiredCapacity: 2, updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() });
});
run('asg-init-launch-template', 'OK', s => { // the launch template's user data; a rolling update that does not wait for signals
  asgOf(s, { init: initOf(), signals: autoscaling.Signals.waitForMinCapacity(), updatePolicy: autoscaling.UpdatePolicy.rollingUpdate({ waitOnResourceSignals: false }) });
}, LT);
run('asg-manual-signal-line', 'OK', s => { // a user-written line in the documented form (--stack/--resource/--region tokens)
  const a = asgOf(s, { signals: autoscaling.Signals.waitForCount(1) });
  a.userData.addCommands('yum install -y aws-cfn-bootstrap', `/opt/aws/bin/cfn-signal -e $? --stack ${cdk.Aws.STACK_NAME} --resource ${cfn(a).logicalId} --region ${cdk.Aws.REGION}`);
}, LT);
run('asg-shared-user-data-stack-id', 'OK', s => { // the ECS AL2023 corpus shape: --stack AWS::StackId, one user data signalling two groups (no cycle)
  const vpc = vpcOf(s);
  const ud = ec2.UserData.forLinux();
  const a = asgOf(s, { userData: ud, signals: autoscaling.Signals.waitForCount(1) }, vpc, 'Standard');
  const b = asgOf(s, { userData: ud, signals: autoscaling.Signals.waitForCount(1) }, vpc, 'Neuron');
  for (const g of [a, b]) { ud.addCommands('set -e', `/opt/aws/bin/cfn-signal -e $? --stack ${cdk.Aws.STACK_ID} --resource ${cfn(g).logicalId} --region ${cdk.Aws.REGION}`); }
}, LT);
run('asg-signal-with-rolling-update', 'OK', s => { // RFC 009 and RFC 008 resources in one stack: one pin (0.4.0 has both)
  const a = asgOf(s, { signals: autoscaling.Signals.waitForCount(1), updatePolicy: autoscaling.UpdatePolicy.rollingUpdate({ waitOnResourceSignals: false }) });
  a.userData.addSignalOnExitCommand(a);
}, LT);
run('asg-signal-replacing-update', 'OK', s => { // ReplacingUpdate keeps the handle: a loss says the replacement reuses the URL
  const a = asgOf(s, { signals: autoscaling.Signals.waitForCount(1), updatePolicy: autoscaling.UpdatePolicy.replacingUpdate() });
  a.userData.addSignalOnExitCommand(a);
});

// ---- mappings: WaitConditionHandle / WaitCondition (L1)
run('wait-condition', 'OK', s => { // Ref handle (sensitive URL output), GetAtt Data, DependsOn the instance that signals the handle URL
  const i = instance(s);
  const h = new cdk.CfnWaitConditionHandle(s, 'Handle');
  i.userData.addCommands(`/opt/aws/bin/cfn-signal -e 0 -d done '${h.ref}'`);
  const w = new cdk.CfnWaitCondition(s, 'Wait', { handle: h.ref, timeout: '600', count: 1 });
  w.addDependency(cfn(i));
  new cdk.CfnOutput(s, 'Data', { value: w.attrData as any });
  new cdk.CfnOutput(s, 'Url', { value: h.ref });
});
run('wait-handle-unreferenced', 'OK', s => { new cdk.CfnWaitConditionHandle(s, 'Handle'); });
run('wait-condition-creation-policy', 'OK', s => { // a WaitCondition with a CreationPolicy: an implicit handle, cfn-signal --resource <WaitCondition>
  const w = new cdk.CfnWaitCondition(s, 'Wait', {});
  w.cfnOptions.creationPolicy = { resourceSignal: { count: 2, timeout: 'PT15M' } };
  instance(s).userData.addCommands(`/opt/aws/bin/cfn-signal -e $? --stack ${cdk.Aws.STACK_NAME} --resource ${w.logicalId} --region ${cdk.Aws.REGION}`);
});

// ---- warnings and losses
run('line-for-unsignalled-resource', 'OK', s => { // EKS-style line naming a group without ResourceSignal: left unchanged, a warning
  const i = instance(s, { init: initOf() });
  i.userData.addCommands('/opt/aws/bin/cfn-signal --exit-code $? --stack P --resource SomeOtherGroup --region us-east-1');
});
run('instance-lt-user-data-cycle', 'OK', s => { // the instance's own launch template holds the line: LaunchTemplate left out of the generation (warning)
  const lt = new ec2.CfnLaunchTemplate(s, 'Lt', { launchTemplateData: { userData: cdk.Fn.base64('#!/bin/bash\n/opt/aws/bin/cfn-signal -e $? --stack P --resource Web --region us-east-1') } });
  const i = new ec2.CfnInstance(s, 'Web', { imageId: 'ami-12345678', launchTemplate: { launchTemplateId: lt.ref, version: lt.attrLatestVersionNumber } });
  i.overrideLogicalId('Web');
  i.cfnOptions.creationPolicy = { resourceSignal: { timeout: 'PT5M' } };
});
const nothingSignals = (s: cdk.Stack) => { instance(s, { resourceSignalTimeout: cdk.Duration.minutes(5) }); };
run('nothing-signals', 'ERROR', nothingSignals); // resourceSignalTimeout alone: no line, the wait could only time out
run('nothing-signals-drop', 'OK', nothingSignals, { [DROP]: true }); // dropped as a loss, as before RFC 008
const windowsInit = (s: cdk.Stack) => { instance(s, { machineImage: windows(), init: initOf() }); };
run('windows-init', 'ERROR', windowsInit); // PowerShell form not verified: refused
run('windows-init-drop', 'OK', windowsInit, { [DROP]: true }); // dropped, user data unchanged
run('windows-signal-on-exit', 'ERROR', s => { const i = instance(s, { machineImage: windows(), resourceSignalTimeout: cdk.Duration.minutes(5) }); i.userData.addSignalOnExitCommand(i); });

// ---- refusals
run('unrecognised-option', 'ERROR', s => { const i = instance(s, { resourceSignalTimeout: cdk.Duration.minutes(5) }); i.userData.addCommands(`/opt/aws/bin/cfn-signal --bogus x -e $? --stack P --resource ${cfn(i).logicalId}`); });
run('command-substitution', 'ERROR', s => { const i = instance(s, { resourceSignalTimeout: cdk.Duration.minutes(5) }); i.userData.addCommands('/opt/aws/bin/cfn-signal -e $? --stack P --resource $(cat /etc/lid)'); });
run('resource-from-token', 'ERROR', s => { // --resource built from a deploy-time value: cannot be recognised
  const i = instance(s, { resourceSignalTimeout: cdk.Duration.minutes(5) });
  const p = new cdk.CfnParameter(s, 'Lid', { default: 'x' });
  i.userData.addCommands(`/opt/aws/bin/cfn-signal -e $? --stack P --resource ${p.valueAsString}`);
});
run('other-stack', 'ERROR', s => { const i = instance(s, { resourceSignalTimeout: cdk.Duration.minutes(5) }); i.userData.addCommands(`/opt/aws/bin/cfn-signal -e $? --stack OtherStack --resource ${cfn(i).logicalId}`); });
run('continued-line', 'ERROR', s => { const i = instance(s, { resourceSignalTimeout: cdk.Duration.minutes(5) }); i.userData.addCommands(`echo start \\`, `  && /opt/aws/bin/cfn-signal -e $? --stack P --resource ${cfn(i).logicalId}`); });
run('heredoc-before', 'ERROR', s => { const i = instance(s, { resourceSignalTimeout: cdk.Duration.minutes(5) }); i.userData.addCommands('cat > /tmp/x <<EOF', 'hello', 'EOF', `/opt/aws/bin/cfn-signal -e $? --stack P --resource ${cfn(i).logicalId}`); });
run('multipart-user-data', 'ERROR', s => { // MultipartUserData: the lines sit in a nested Fn::Base64
  const inner = ec2.UserData.forLinux();
  const mp = new ec2.MultipartUserData();
  mp.addUserDataPart(inner, ec2.MultipartBody.SHELL_SCRIPT, true);
  const i = instance(s, { userData: mp, resourceSignalTimeout: cdk.Duration.minutes(5) });
  inner.addCommands(`/opt/aws/bin/cfn-signal -e $? --stack P --resource ${cfn(i).logicalId}`);
});
run('multipart-user-data-drop', 'OK', s => { // the text names the target: dropped as a loss
  const inner = ec2.UserData.forLinux();
  const mp = new ec2.MultipartUserData();
  mp.addUserDataPart(inner, ec2.MultipartBody.SHELL_SCRIPT, true);
  const i = instance(s, { userData: mp, resourceSignalTimeout: cdk.Duration.minutes(5) });
  inner.addCommands(`/opt/aws/bin/cfn-signal -e $? --stack P --resource ${cfn(i).logicalId}`);
}, { [DROP]: true });
run('timeout-over-12h', 'ERROR', s => { const i = instance(s, { init: initOf() }); cfn(i).addOverride('CreationPolicy.ResourceSignal.Timeout', 'PT13H'); });
run('timeout-deploy-time', 'ERROR', s => { const i = instance(s, { init: initOf() }); cfn(i).addOverride('CreationPolicy.ResourceSignal.Timeout', new cdk.CfnParameter(s, 'T', { default: 'PT5M' }).valueAsString); });
run('count-zero', 'ERROR', s => { const i = instance(s, { init: initOf() }); cfn(i).addOverride('CreationPolicy.ResourceSignal.Count', 0); });
run('wait-condition-literal-handle', 'ERROR', s => { new cdk.CfnWaitCondition(s, 'Wait', { handle: 'https://example.com/x', timeout: '60' }); });
run('wait-condition-policy-and-handle', 'ERROR', s => {
  const h = new cdk.CfnWaitConditionHandle(s, 'Handle');
  const w = new cdk.CfnWaitCondition(s, 'Wait', { handle: h.ref, timeout: '60' });
  w.cfnOptions.creationPolicy = { resourceSignal: { timeout: 'PT5M' } };
  instance(s).userData.addCommands(`/opt/aws/bin/cfn-signal -e $? --stack P --resource ${w.logicalId}`);
});
run('wait-condition-ref', 'ERROR', s => { // Ref of a WaitCondition has no cfncompat counterpart
  const h = new cdk.CfnWaitConditionHandle(s, 'Handle');
  new cdk.CfnOutput(s, 'W', { value: new cdk.CfnWaitCondition(s, 'Wait', { handle: h.ref, timeout: '60' }).ref });
});
run('asg-creation-policy-alone', 'ERROR', s => { cfn(asgOf(s)).cfnOptions.creationPolicy = { autoScalingCreationPolicy: { minSuccessfulInstancesPercent: 50 } }; });
// out of scope, refused with the existing messages: signal waits on rolling updates, CodeDeploy alias updates (probes-updatepolicy)
run('rolling-wait-on-signals', 'ERROR', s => {
  const a = asgOf(s, { signals: autoscaling.Signals.waitForCount(1), updatePolicy: autoscaling.UpdatePolicy.rollingUpdate({ waitOnResourceSignals: true }) });
  a.userData.addSignalOnExitCommand(a);
}, LT);

// ---- the 16 KB user-data limit: metadata inlined to exactly 16384 bytes, then one byte more
const sized = (n: number | (() => number)) => (s: cdk.Stack) => { instance(s, { init: initOf('x'.repeat(typeof n === 'number' ? n : n())) }); };
run('size-calibration', 'OK', sized(1000));
let measured: number | undefined;
/** user-data bytes of the calibration app: its own synth, so that every size case runs alone */
const bytes = () => (measured ??= Object.values<number>(reportOf(path.join(outRoot, 'size-calibration.measure'), sized(1000)).userDataBytes)[0]);
run('size-at-limit', 'OK', sized(() => 1000 + 16384 - bytes()));
run('size-over-limit', 'ERROR', sized(() => 1000 + 16384 - bytes() + 1));
// a deploy-time value in the metadata counts its literal text and is listed as unknown (0 bytes): over the limit is still an error
const sizedTok = (n: () => number) => (s: cdk.Stack) => { instance(s, { init: initOf(cdk.Fn.join('', [cdk.Aws.REGION, 'x'.repeat(n())])) }); };
run('size-token-over-limit', 'ERROR', sizedTok(() => 1000 + 16384 - bytes() + 1));
run('size-token-over-limit-drop', 'ERROR', sizedTok(() => 1000 + 16384 - bytes() + 1), { [DROP]: true }); // the limit is not a policy
run('size-token-near-limit', 'OK', sizedTok(() => 1000 + 16384 - bytes() - 500)); // within 1 KB with an unknown value: a warning

// ---- user data the rewrite cannot parse (Fn::Sub, the CloudFormation-template shape): attributed by its --resource words
const subInstance = (s: cdk.Stack, lid: string, signal: boolean, init: boolean) => {
  const i = new ec2.CfnInstance(s, lid, { imageId: 'ami-12345678', instanceType: 't3.micro', userData: cdk.Fn.base64(cdk.Fn.sub('#!/bin/bash -xe\n'
    + `/opt/aws/bin/cfn-init -v --stack \${AWS::StackName} --resource ${lid} --region \${AWS::Region}\n`
    + (signal ? `/opt/aws/bin/cfn-signal -e $? --stack \${AWS::StackName} --resource ${lid} --region \${AWS::Region}\n` : ''))) });
  i.overrideLogicalId(lid);
  if (init) { i.addMetadata('AWS::CloudFormation::Init', { config: { commands: { a: { command: 'echo hi' } } } }); }
  if (signal) { i.cfnOptions.creationPolicy = { resourceSignal: { timeout: 'PT5M' } }; }
};
run('sub-user-data', 'ERROR', s => { subInstance(s, 'WebServer', true, true); });
run('sub-user-data-drop', 'OK', s => { subInstance(s, 'WebServer', true, true); }, { [DROP]: true }); // the ResourceSignal and the Init metadata dropped as losses (as before RFC 008)
run('sub-user-data-unrelated', 'OK', s => { subInstance(s, 'Other', false, false); instance(s, { init: initOf() }); }); // names no target and no Init resource: a warning
run('sub-user-data-init-other', 'ERROR', s => { subInstance(s, 'Other', false, true); instance(s, { init: initOf() }); }); // its cfn-init line cannot be rewritten
run('sub-user-data-init-other-drop', 'OK', s => { subInstance(s, 'Other', false, true); instance(s, { init: initOf() }); }, { [DROP]: true }); // left unchanged with a warning; Web still mapped
run('command-substitution-drop', 'OK', s => { // a line tied to no target stays as written; the target with no rewritten line is dropped
  const i = instance(s, { resourceSignalTimeout: cdk.Duration.minutes(5) });
  i.userData.addCommands('/opt/aws/bin/cfn-signal -e $? --stack P --resource $(cat /etc/lid)');
}, { [DROP]: true });

// ---- flattened nested stacks: the nested stack is one resource in CloudFormation, so whatever depends on it, or that it depends on, waits as a whole
const nestedAmi = () => ec2.MachineImage.genericLinux({ 'us-east-1': 'ami-12345678' });
run('nested-consumer', 'OK', s => { // a parent instance's id passed as a nested parameter: every resource of the nested stack waits for its signal
  const i = instance(s, { init: initOf(), machineImage: nestedAmi() });
  const n = new cdk.NestedStack(s, 'Inner');
  new ssm.StringParameter(n, 'Id', { stringValue: i.instanceId });
  new s3.Bucket(n, 'Other');
});
run('nested-producer', 'OK', s => { // a parent resource reading a nested output waits for the signals inside the nested stack
  const n = new cdk.NestedStack(s, 'Inner');
  const i = instance(n, { init: initOf(), machineImage: nestedAmi() });
  new ssm.StringParameter(s, 'Id', { stringValue: i.instanceId });
  new cdk.CfnOutput(s, 'InstanceId', { value: i.instanceId });
});
run('nested-depends-on', 'OK', s => { // DependsOn a nested stack holding a signalled instance
  const n = new cdk.NestedStack(s, 'Inner');
  instance(n, { init: initOf(), machineImage: nestedAmi() });
  new s3.Bucket(s, 'After').node.addDependency(n);
});

// ---- option signalBucket: an existing versioned bucket for every handle, nested stacks included; no cfncompat_signals
run('signal-bucket-option', 'OK', s => {
  instance(s, { init: initOf(), machineImage: nestedAmi() });
  instance(new cdk.NestedStack(s, 'Inner'), { init: initOf(), machineImage: nestedAmi() });
}, {}, { signalBucket: 'my-signals' });
