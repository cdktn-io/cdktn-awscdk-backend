/**
 * CDK Pipelines probes (docs/pipelines.md). Usage: tsx probes-pipelines.ts <lib|src> <outdir>
 * Each case builds a tiny app and prints the expected outcome, then OK/ERROR plus what it checks: the pipeline's stages
 * and actions, each CodeBuild project's build commands, the stack directories. A line ending in `!! UNEXPECTED`
 * differs from the stated expectation. `validate-pipelines.sh` validates every case that synthesizes.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as actions from 'aws-cdk-lib/aws-codepipeline-actions';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as pipelines from 'aws-cdk-lib/pipelines';
import { S3Backend } from 'cdktn';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);
const { TerraformDeployStep } = require(`./${srcDir}/pipelines`);
fs.mkdirSync(outRoot, { recursive: true });

const env = { account: '111111111111', region: 'us-east-1' };
const s3State = (tf: any, stack: cdk.Stack) => new S3Backend(tf, { bucket: 'tfstate', key: `p/${stack.stackName}.tfstate`, region: 'us-east-1', useLockfile: true });
const cli = { installCommands: ['npm install -g ./tools/aws-cdk.tgz ./tools/cdktn-awscdk-engine.tgz'], plugin: '"$(npm root -g)/@cdktn/awscdk-engine"' };
const access = [new iam.PolicyStatement({ actions: ['sqs:*'], resources: ['*'] })];

function run(name: string, expect: 'OK' | 'ERROR', build: (s: cdk.Stack, app: cdk.App) => void, backend: Record<string, any> = { backend: s3State }, more?: (t: any) => any) {
  const outdir = path.join(outRoot, name);
  fs.rmSync(outdir, { recursive: true, force: true });
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1', ...backend }), context: { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' } } });
  let got: string, line: string;
  try {
    build(new cdk.Stack(app, 'P', { env }), app);
    app.synth();
    got = 'OK';
    line = JSON.stringify(show(outdir, more));
  } catch (e: any) {
    got = 'ERROR';
    line = String(e.message).split('\n')[0].slice(0, 700);
  }
  console.log(`${name} expect ${expect} ${got} ${line}${got === expect ? '' : ' !! UNEXPECTED'}`);
}

function show(outdir: string, more?: (t: any) => any) {
  const dirs = [path.join(outdir, 'terraform', 'stacks'), ...fs.readdirSync(outdir).filter(d => d.startsWith('assembly-')).map(d => path.join(outdir, d, 'terraform', 'stacks'))];
  const stacks = dirs.flatMap(d => fs.existsSync(d) ? fs.readdirSync(d).map(s => path.relative(outdir, path.join(d, s))) : []);
  const t = JSON.parse(fs.readFileSync(path.join(outdir, 'terraform', 'stacks', 'P', 'cdk.tf.json'), 'utf8'));
  const p: any = Object.values(t.resource?.awscc_codepipeline_pipeline ?? {})[0];
  const commands = Object.fromEntries(Object.entries<any>(t.resource?.awscc_codebuild_project ?? {}).map(([k, v]) => {
    const phases = JSON.parse(v.source.build_spec).phases;
    return [k.replace(/[0-9A-F]{8}$/, ''), phases.build.commands.filter((c: string) => /cdk /.test(c))];
  }));
  return { stacks, backend: Object.keys(t.terraform.backend)[0], stages: p?.stages.map((s: any) => `${s.name}:${s.actions.map((a: any) => a.name).join(',')}`), commands, ...more?.(t) };
}

const synth = () => new pipelines.ShellStep('Synth', {
  input: pipelines.CodePipelineSource.connection('o/r', 'main', { connectionArn: 'arn:aws:codeconnections:us-east-1:111111111111:connection/abc' }),
  commands: ['npm ci', 'cdk synth'],
});
const stage = (app: cdk.App, id = 'Prod') => {
  const st = new cdk.Stage(app, id, { env });
  new sqs.Queue(new cdk.Stack(st, 'Service'), 'Q');
  return st;
};

// 1. a Stage passed to addStage: refused at addStage (StageDeployment.fromStage), before CloudFormation actions exist
run('addstage-refused', 'ERROR', (s, app) => {
  new pipelines.CodePipeline(s, 'Pipeline', { selfMutation: false, synth: synth() }).addStage(stage(app));
});
// 1b. the same through a wave
run('wave-addstage-refused', 'ERROR', (s, app) => {
  new pipelines.CodePipeline(s, 'Pipeline', { selfMutation: false, synth: synth() }).addWave('W').addStage(stage(app));
});
// 2. selfMutation left on: its SelfMutate step runs the stock CLI
run('selfmutation-refused', 'ERROR', s => { new pipelines.CodePipeline(s, 'Pipeline', { synth: synth() }); });
// 3. a Stage in the same app as a pipeline, not passed to addStage: synthesizes (the former refusal)
run('stage-beside-pipeline', 'OK', (s, app) => {
  new pipelines.CodePipeline(s, 'Pipeline', { selfMutation: false, synth: synth() });
  stage(app);
});
// 4. the shape of docs/pipelines.md: self-update wave first, a wave deploying the Stage (terraform), one more on tofu
run('deploy-steps', 'OK', (s, app) => {
  const p = new pipelines.CodePipeline(s, 'Pipeline', { selfMutation: false, synth: synth() });
  TerraformDeployStep.addSelfUpdateWave(p, { cli, rolePolicyStatements: access });
  p.addWave('Prod', { post: [new TerraformDeployStep('DeployProd', { pipeline: p, deploy: stage(app), cli, rolePolicyStatements: access })] });
  const other = new cdk.Stack(app, 'Other', { env });
  new sqs.Queue(other, 'Q');
  p.addWave('Other', { post: [new TerraformDeployStep('DeployOther', { pipeline: p, deploy: [other], cli, tool: 'tofu', rolePolicyStatements: access, deployArgs: ['--exclusively'] })] });
});
// 5. a deployed Stage with the default local backend: the state would die with the build container
run('local-state-refused', 'ERROR', (s, app) => {
  const p = new pipelines.CodePipeline(s, 'Pipeline', { selfMutation: false, synth: synth() });
  p.addWave('Prod', { post: [new TerraformDeployStep('DeployProd', { pipeline: p, deploy: stage(app), cli, rolePolicyStatements: access })] });
}, {});
// 6. the self-update wave added after another wave: refused, it would run after the stages it should precede
run('selfupdate-late-refused', 'ERROR', (s, app) => {
  const p = new pipelines.CodePipeline(s, 'Pipeline', { selfMutation: false, synth: synth() });
  p.addWave('Prod', { post: [new TerraformDeployStep('DeployProd', { pipeline: p, deploy: stage(app), cli, rolePolicyStatements: access })] });
  TerraformDeployStep.addSelfUpdateWave(p, { cli, rolePolicyStatements: access });
});
// 7. no install commands for the CLI fork: refused (no npm default exists)
run('cli-required', 'ERROR', (s, app) => {
  const p = new pipelines.CodePipeline(s, 'Pipeline', { selfMutation: false, synth: synth() });
  p.addWave('Prod', { post: [new TerraformDeployStep('DeployProd', { pipeline: p, deploy: stage(app), cli: { installCommands: [], plugin: 'x' }, rolePolicyStatements: access })] });
});
// 8. the forms Cloud Control reads back (the live run's perpetual diff): an S3 source without polling (a boolean
// PollForSourceChanges) and an unencrypted artifact bucket (CodeBuild EncryptionKey alias/aws/s3); the CodeBuild
// actions' ProjectName references stay references
run('read-back-forms', 'OK', s => {
  const input = pipelines.CodePipelineSource.s3(s3.Bucket.fromBucketName(s, 'Src', 'src'), 'source.zip', { trigger: actions.S3Trigger.NONE });
  const p = new pipelines.CodePipeline(s, 'Pipeline', { selfMutation: false, synth: new pipelines.ShellStep('Synth', { input, commands: ['cdk synth'] }) });
  TerraformDeployStep.addSelfUpdateWave(p, { cli, rolePolicyStatements: access });
}, undefined, t => ({
  encryptionKeys: [...new Set(Object.values<any>(t.resource.awscc_codebuild_project).map(v => v.encryption_key))],
  configurations: Object.fromEntries((Object.values<any>(t.resource.awscc_codepipeline_pipeline)[0] as any).stages
    .flatMap((s: any) => s.actions.map((a: any) => [a.name, a.configuration]))),
}));
