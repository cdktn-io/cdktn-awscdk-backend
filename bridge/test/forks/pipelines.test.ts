/**
 * TerraformDeployStep and s3BackendStatements (src/pipelines.ts): what the synthesized buildspec commands do not show.
 * The refusals and the synthesized pipeline shape are pinned by probes-pipelines.ts. Needs the fork packages.
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as pipelines from 'aws-cdk-lib/pipelines';
import { CdktnSynthesisBackend } from '../../src';
import { TerraformDeployStep, s3BackendStatements } from '../../src/pipelines';

const env = { account: '111111111111', region: 'us-east-1' };
const cli = { installCommands: ['npm install -g ./tools/cli.tgz ./tools/engine.tgz'], plugin: '/opt/engine' };
const access = [new iam.PolicyStatement({ actions: ['sqs:*'], resources: ['*'] })];

function setup() {
  const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-pipelines-'));
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1' }) });
  const pipeline = new pipelines.CodePipeline(new cdk.Stack(app, 'P', { env }), 'Pipeline', {
    selfMutation: false,
    synth: new pipelines.ShellStep('Synth', { input: pipelines.CodePipelineSource.gitHub('o/r', 'main'), commands: ['cdk synth'] }),
  });
  const stage = new cdk.Stage(app, 'Prod', { env });
  new sqs.Queue(new cdk.Stack(stage, 'Service'), 'Q');
  return { pipeline, stage };
}

test('the deploy step: cloud assembly input, tool then CLI install, engine binary, stack selection', () => {
  const { pipeline, stage } = setup();
  const step = new TerraformDeployStep('Deploy', { pipeline, deploy: stage, cli, tool: 'tofu', toolVersion: '1.10.7', rolePolicyStatements: access });
  assert.equal(step.inputs[0].fileSet, pipeline.cloudAssemblyFileSet);
  assert.match(step.installCommands.join('\n'), /opentofu\/releases\/download\/v1\.10\.7\/tofu_1\.10\.7_linux_\$ARCH\.zip/);
  assert.equal(step.installCommands.at(-1), cli.installCommands[0]);
  assert.equal(step.env.TERRAFORM_BINARY_NAME, 'tofu');
  const own = new TerraformDeployStep('Own', { pipeline, deploy: [new cdk.Stack(stage, 'Other')], cli, toolInstallCommands: [], rolePolicyStatements: access });
  assert.deepEqual(own.installCommands, cli.installCommands);
  assert.equal(own.commands[0].split(' --')[0], "cdk -a . deploy 'Prod/Other'");
});

test('the deploy step refuses an empty selection', () => {
  const { pipeline } = setup();
  assert.throws(() => new TerraformDeployStep('D', { pipeline, deploy: [], cli, rolePolicyStatements: access }), /TerraformDeployStep D: nothing to deploy/);
});

test('s3BackendStatements: the bucket listing, the state objects and their lock files', () => {
  const s = new cdk.Stack();
  const docs = s3BackendStatements('b', 'k/*').map(x => s.resolve(x.toStatementJson()));
  assert.deepEqual(docs.map(d => d.Action), ['s3:ListBucket', ['s3:GetObject', 's3:PutObject'], ['s3:GetObject', 's3:PutObject', 's3:DeleteObject']]);
  assert.match(JSON.stringify(docs[2].Resource), /:s3:::b\/k\/\*\.tflock/);
});
