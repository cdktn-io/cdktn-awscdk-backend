/**
 * CDK Pipelines on Terraform (`@cdktn/awscdk-backend/pipelines`): CodeBuild steps that deploy bridged stacks with the
 * CDK CLI fork and the terraform engine, instead of CloudFormation actions (addStage) and the stock-CLI SelfMutate step.
 * Host binding only: aws-cdk-lib/pipelines, iam and the synthesizer's remote-state check.
 */
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as pipelines from 'aws-cdk-lib/pipelines';
import { remoteStateRequired } from './synthesizer';

/** How the build container gets the CDK CLI fork and the engine plugin: neither is published to npm */
export interface EngineCli {
  /** commands that install the CLI fork (cdktn-io/aws-cdk-cli, `seam/deployment-engine`) and `@cdktn/awscdk-engine` */
  readonly installCommands: string[];
  /**
   * `--plugin` value, inserted into the shell command as is (so `"$(npm root -g)/@cdktn/awscdk-engine"` works): an
   * absolute path, or a module name the CLI resolves from its own location (engine/README.md)
   */
  readonly plugin: string;
  /** the command that runs the CLI fork after the install; default `cdk` */
  readonly command?: string;
}

export interface TerraformDeployStepOptions extends Omit<pipelines.CodeBuildStepProps,
  'input' | 'commands' | 'installCommands' | 'primaryOutputDirectory' | 'rolePolicyStatements' | 'envFromCfnOutputs'> {
  readonly cli: EngineCli;
  /** `terraform` or `tofu`; default `terraform` */
  readonly tool?: 'terraform' | 'tofu';
  /** the release downloaded into the container; default 1.17.0 for terraform, 1.13.2 for tofu */
  readonly toolVersion?: string;
  /** replaces the download (for an image that has the tool already: `[]`) */
  readonly toolInstallCommands?: string[];
  /**
   * The CodeBuild role's permissions, required: state backend access (`s3BackendStatements`), the Cloud Control and
   * service actions of the resources deployed, asset publishing. Nothing is granted by default (docs/pipelines.md).
   */
  readonly rolePolicyStatements: iam.PolicyStatement[];
  /** extra `cdk deploy` arguments */
  readonly deployArgs?: string[];
}

export interface TerraformDeployStepProps extends TerraformDeployStepOptions {
  /** the pipeline whose synth output (the cloud assembly) the step deploys from */
  readonly pipeline: pipelines.PipelineBase;
  /** what `cdk deploy` selects: every stack of a Stage (`<path>/*`), or the given stacks */
  readonly deploy: cdk.Stage | cdk.Stack[];
}

const DEFAULT_VERSION = { terraform: '1.17.0', tofu: '1.13.2' };

/** download, checksum check (SHA256SUMS of the same release, not signature-checked) and install into /usr/local/bin */
function toolInstall(tool: 'terraform' | 'tofu', v: string): string[] {
  const base = tool === 'terraform'
    ? `https://releases.hashicorp.com/terraform/${v}/terraform_${v}`
    : `https://github.com/opentofu/opentofu/releases/download/v${v}/tofu_${v}`;
  return [
    'ARCH=$(uname -m | sed -e s/x86_64/amd64/ -e s/aarch64/arm64/)',
    `curl -fsSLo /tmp/${tool}.zip "${base}_linux_$ARCH.zip" && curl -fsSLo /tmp/${tool}.sums "${base}_SHA256SUMS"`,
    `(cd /tmp && echo "$(grep " ${tool}_${v}_linux_$ARCH.zip$" ${tool}.sums | cut -d' ' -f1)  ${tool}.zip" | sha256sum -c -)`,
    `unzip -o -d /usr/local/bin /tmp/${tool}.zip ${tool} && ${tool} version`,
  ];
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * A CodeBuild step that runs `cdk -a . deploy <selection> --require-approval=never` with the CLI fork and the terraform
 * engine on the pipeline's cloud assembly. Add it to a wave (`pre`/`post`); the stacks it deploys need a remote backend.
 */
export class TerraformDeployStep extends pipelines.CodeBuildStep {
  /**
   * Adds the replacement of CodePipeline's self-mutation as the pipeline's first wave (`UpdatePipeline`): a step that
   * deploys the pipeline's own stack. The pipeline needs `selfMutation: false`.
   */
  public static addSelfUpdateWave(pipeline: pipelines.PipelineBase, options: TerraformDeployStepOptions): pipelines.Wave {
    if (pipeline.waves.length) {
      throw new Error(`[cdktn-bridge] ${pipeline.node.path}: add the self-update wave before the other waves (${pipeline.waves.map(w => w.id).join(', ')}), so they run after the pipeline is updated`);
    }
    const step = new TerraformDeployStep('SelfUpdate', { ...options, pipeline, deploy: [cdk.Stack.of(pipeline)] });
    return pipeline.addWave('UpdatePipeline', { pre: [step] });
  }

  constructor(id: string, props: TerraformDeployStepProps) {
    const { pipeline, deploy, cli, tool = 'terraform', toolVersion, toolInstallCommands, deployArgs = [], env, ...rest } = props;
    if (!cli?.installCommands?.length || !cli.plugin) {
      throw new Error(`[cdktn-bridge] TerraformDeployStep ${id}: cli.installCommands and cli.plugin are required (the CLI fork and @cdktn/awscdk-engine are not on npm)`);
    }
    const targets: Array<cdk.Stage | cdk.Stack> = cdk.Stage.isStage(deploy) ? [deploy] : deploy;
    if (!targets.length) { throw new Error(`[cdktn-bridge] TerraformDeployStep ${id}: nothing to deploy`); }
    const selection = targets.map(t => quote(cdk.Stage.isStage(t) ? `${t.node.path}/*` : t.node.path));
    super(id, {
      ...rest,
      input: pipeline.cloudAssemblyFileSet,
      installCommands: [...(toolInstallCommands ?? toolInstall(tool, toolVersion ?? DEFAULT_VERSION[tool])), ...cli.installCommands],
      commands: [[cli.command ?? 'cdk', '-a', '.', 'deploy', ...selection, '--require-approval=never', '--plugin', cli.plugin, ...deployArgs].join(' ')],
      env: { TERRAFORM_BINARY_NAME: tool, TF_IN_AUTOMATION: '1', CHECKPOINT_DISABLE: '1', ...env },
    });
    for (const t of targets) { remoteStateRequired.set(t, `${pipeline.node.path}/${id}`); }
  }
}

/**
 * Least-privilege statements for an S3 backend with `use_lockfile` (Terraform >= 1.10, OpenTofu >= 1.10): list the
 * bucket, read and write the state objects under `keyPattern` and their `.tflock` files.
 */
export function s3BackendStatements(bucket: string, keyPattern: string): iam.PolicyStatement[] {
  const arn = (k: string) => `arn:${cdk.Aws.PARTITION}:s3:::${bucket}/${k}`;
  return [
    new iam.PolicyStatement({ actions: ['s3:ListBucket'], resources: [`arn:${cdk.Aws.PARTITION}:s3:::${bucket}`] }),
    new iam.PolicyStatement({ actions: ['s3:GetObject', 's3:PutObject'], resources: [arn(keyPattern)] }),
    new iam.PolicyStatement({ actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'], resources: [arn(`${keyPattern}.tflock`)] }),
  ];
}
