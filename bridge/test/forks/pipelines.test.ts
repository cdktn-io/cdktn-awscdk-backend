/** CDK Pipelines on Terraform (src/pipelines.ts, the pipeline refusals in src/synthesizer.ts). Needs the fork packages. */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as pipelines from 'aws-cdk-lib/pipelines';
import { S3Backend } from 'cdktn';
import { CdktnSynthesisBackend } from '../../src';
import { TerraformDeployStep, s3BackendStatements } from '../../src/pipelines';

const env = { account: '111111111111', region: 'us-east-1' };
const cli = { installCommands: ['npm install -g ./tools/cli.tgz ./tools/engine.tgz'], plugin: '/opt/engine' };
const access = [new iam.PolicyStatement({ actions: ['sqs:*'], resources: ['*'] })];

function setup(opts: { remote?: boolean; selfMutation?: boolean } = {}) {
  const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-pipelines-'));
  const backend = new CdktnSynthesisBackend({
    region: 'us-east-1',
    ...(opts.remote === false ? {} : { backend: (tf, stack) => new S3Backend(tf, { bucket: 'state', key: `p/${stack.stackName}.tfstate`, region: 'us-east-1' }) }),
  });
  const app = new cdk.App({ outdir, synthesisBackendBeta1: backend, context: { targetVersions: { terraform: '>=1.10.0', opentofu: '>=1.10.0' } } });
  const stack = new cdk.Stack(app, 'P', { env });
  const pipeline = new pipelines.CodePipeline(stack, 'Pipeline', {
    selfMutation: opts.selfMutation ?? false,
    synth: new pipelines.ShellStep('Synth', { input: pipelines.CodePipelineSource.gitHub('o/r', 'main'), commands: ['cdk synth'] }),
  });
  const stage = new cdk.Stage(app, 'Prod', { env });
  new sqs.Queue(new cdk.Stack(stage, 'Service'), 'Q');
  return { app, stack, pipeline, stage, outdir };
}

test('a Stage passed to addStage is refused at addStage, naming the replacement', () => {
  const { pipeline, stage } = setup();
  assert.throws(() => pipeline.addStage(stage), /Prod is passed to a pipeline's addStage.*TerraformDeployStep/);
  assert.throws(() => pipeline.addWave('W').addStage(stage), /Prod is passed to a pipeline's addStage/);
});

test('a Stage beside a pipeline (not passed to addStage) synthesizes', () => {
  const { app, outdir } = setup();
  app.synth();
  assert.ok(fs.existsSync(path.join(outdir, 'assembly-Prod', 'terraform', 'stacks', 'ProdServiceC810982D', 'cdk.tf.json')));
});

test('selfMutation left on is refused at synth', () => {
  const { app } = setup({ selfMutation: true });
  assert.throws(() => app.synth(), /P\/Pipeline has selfMutation on: .*stock CDK CLI.*addSelfUpdateWave/);
});

test('the deploy step: tool install, CLI install, cdk deploy of the Stage from the cloud assembly', () => {
  const { pipeline, stage } = setup();
  const step = new TerraformDeployStep('Deploy', { pipeline, deploy: stage, cli, tool: 'tofu', toolVersion: '1.10.7', rolePolicyStatements: access, deployArgs: ['-v'] });
  assert.equal(step.inputs[0].fileSet, pipeline.cloudAssemblyFileSet);
  assert.deepEqual(step.commands, ["cdk -a . deploy 'Prod/*' --require-approval=never --plugin /opt/engine -v"]);
  assert.match(step.installCommands.join('\n'), /opentofu\/releases\/download\/v1\.10\.7\/tofu_1\.10\.7_linux_\$ARCH\.zip/);
  assert.equal(step.installCommands.at(-1), cli.installCommands[0]);
  assert.equal(step.env.TERRAFORM_BINARY_NAME, 'tofu');
  assert.deepEqual(step.rolePolicyStatements, access);
  const own = new TerraformDeployStep('Own', { pipeline, deploy: [new cdk.Stack(stage, 'Other')], cli, toolInstallCommands: [], rolePolicyStatements: access });
  assert.deepEqual(own.installCommands, cli.installCommands);
  assert.equal(own.commands[0].split(' --')[0], "cdk -a . deploy 'Prod/Other'");
});

test('the deploy step requires the CLI install and something to deploy', () => {
  const { pipeline, stage } = setup();
  assert.throws(() => new TerraformDeployStep('D', { pipeline, deploy: stage, cli: { installCommands: [], plugin: 'x' }, rolePolicyStatements: access }), /cli.installCommands and cli.plugin are required/);
  assert.throws(() => new TerraformDeployStep('D', { pipeline, deploy: [], cli, rolePolicyStatements: access }), /nothing to deploy/);
});

test('the self-update wave deploys the pipeline stack and must come first', () => {
  const { pipeline, stage } = setup();
  const wave = TerraformDeployStep.addSelfUpdateWave(pipeline, { cli, rolePolicyStatements: access });
  assert.equal(wave.id, 'UpdatePipeline');
  assert.match((wave.pre[0] as TerraformDeployStep).commands[0], /^cdk -a \. deploy 'P' /);
  pipeline.addWave('Prod', { post: [new TerraformDeployStep('DeployProd', { pipeline, deploy: stage, cli, rolePolicyStatements: access })] });
  const late = setup();
  late.pipeline.addWave('W');
  assert.throws(() => TerraformDeployStep.addSelfUpdateWave(late.pipeline, { cli, rolePolicyStatements: access }), /before the other waves \(W\)/);
});

test('a Stage deployed by a step with the local backend is refused at synth', () => {
  const { app, pipeline, stage } = setup({ remote: false });
  pipeline.addWave('Prod', { post: [new TerraformDeployStep('DeployProd', { pipeline, deploy: stage, cli, rolePolicyStatements: access })] });
  assert.throws(() => app.synth(), /Prod\/Service is deployed by the pipeline step P\/Pipeline\/DeployProd but has the local backend/);
});

test('s3BackendStatements: the bucket listing, the state objects and their lock files', () => {
  const s = new cdk.Stack();
  const docs = s3BackendStatements('b', 'k/*').map(x => s.resolve(x.toStatementJson()));
  assert.deepEqual(docs.map(d => d.Action), ['s3:ListBucket', ['s3:GetObject', 's3:PutObject'], ['s3:GetObject', 's3:PutObject', 's3:DeleteObject']]);
  assert.match(JSON.stringify(docs[2].Resource), /:s3:::b\/k\/\*\.tflock/);
});
