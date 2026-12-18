/**
 * App H: CDK Pipelines with everything on Terraform (docs/pipelines.md). The pipeline stack is on the bridge, with
 * selfMutation off and TerraformDeployStep's self-update wave first; the application Stage is not passed to addStage
 * but deployed by a TerraformDeployStep in a wave. Every stack keeps its state in S3 (the build containers are ephemeral).
 * Usage: tsx apps/h-pipeline.ts <outdir> [terraform|tofu]
 */
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as pipelines from 'aws-cdk-lib/pipelines';
import { S3Backend } from 'cdktn';
import type { Construct } from 'constructs';
import { CdktnSynthesisBackend } from '@cdktn/awscdk-backend';
import { TerraformDeployStep, s3BackendStatements } from '@cdktn/awscdk-backend/pipelines';

const env = { account: '111111111111', region: 'us-east-1' };
const STATE_BUCKET = 'example-tfstate-111111111111';
const STATE_PREFIX = 'pipeline-demo';

class ServiceStage extends cdk.Stage {
  constructor(scope: Construct, id: string, props: cdk.StageProps) {
    super(scope, id, props);
    const s = new cdk.Stack(this, 'Service');
    new sqs.Queue(s, 'Jobs', { visibilityTimeout: cdk.Duration.seconds(60) });
    new s3.Bucket(s, 'Reports', { enforceSSL: true });
  }
}

export function build(app: cdk.App, tool: 'terraform' | 'tofu' = 'terraform') {
  const pipelineStack = new cdk.Stack(app, 'PipelineStack', { env });
  const source = pipelines.CodePipelineSource.connection('example-org/service', 'main', {
    connectionArn: `arn:aws:codeconnections:${env.region}:${env.account}:connection/00000000-0000-0000-0000-000000000000`,
    triggerOnPush: true,
  });
  const pipeline = new pipelines.CodePipeline(pipelineStack, 'Pipeline', {
    selfMutation: false,
    // the app and the CLI fork come from the repository (tools/ holds the unpublished tarballs)
    synth: new pipelines.ShellStep('Synth', { input: source, commands: ['npm ci', 'npm install -g ./tools/aws-cdk-*.tgz', 'cdk synth'] }),
  });

  const common = {
    tool,
    additionalInputs: { src: source },
    cli: {
      installCommands: ['npm install -g ./src/tools/aws-cdk-*.tgz ./src/tools/cdktn-awscdk-engine-*.tgz'],
      plugin: '"$(npm root -g)/@cdktn/awscdk-engine"',
    },
  };
  // what each deploy needs: the state objects, Cloud Control, the services behind it, the cfncompat lookups
  const deployAccess = (services: string[]) => [
    ...s3BackendStatements(STATE_BUCKET, `${STATE_PREFIX}/*`),
    new iam.PolicyStatement({ actions: ['cloudformation:CreateResource', 'cloudformation:GetResource', 'cloudformation:UpdateResource',
      'cloudformation:DeleteResource', 'cloudformation:ListResources', 'cloudformation:GetResourceRequestStatus'], resources: ['*'] }),
    new iam.PolicyStatement({ actions: [...services.map(s => `${s}:*`), 'sts:GetCallerIdentity'], resources: ['*'] }),
  ];

  TerraformDeployStep.addSelfUpdateWave(pipeline, { ...common, rolePolicyStatements: deployAccess(['codepipeline', 'codebuild', 'iam', 's3', 'logs', 'codestar-connections', 'codeconnections']) });

  const prod = new ServiceStage(app, 'Prod', { env });
  pipeline.addWave('Prod', {
    post: [new TerraformDeployStep('DeployProd', { ...common, pipeline, deploy: prod, rolePolicyStatements: deployAccess(['sqs', 's3']) })],
  });
  return pipelineStack;
}

export function backend() {
  return new CdktnSynthesisBackend({
    region: env.region,
    backend: (tf, stack) => new S3Backend(tf, { bucket: STATE_BUCKET, key: `${STATE_PREFIX}/${stack.stackName}.tfstate`, region: env.region, useLockfile: true }),
  });
}

if (require.main === module) {
  const [outdir, tool = 'terraform'] = process.argv.slice(2);
  const app = new cdk.App({ outdir, synthesisBackendBeta1: backend(), context: { targetVersions: { terraform: '>=1.10.0', opentofu: '>=1.10.0' } } });
  build(app, tool as 'terraform');
  app.synth();
}
