# CDK Pipelines on Terraform

A `pipelines.CodePipeline` app can run with everything on Terraform: the pipeline stack synthesizes through the
bridge, and CodeBuild steps deploy the pipeline stack and the application Stages with the CDK CLI fork and the
terraform engine ([cli.md](cli.md)). Nothing goes through CloudFormation. What this needs:

- `selfMutation: false`, and `TerraformDeployStep.addSelfUpdateWave(...)` as the first wave instead;
- the application Stages are **not** passed to `addStage`: a `TerraformDeployStep` in a wave deploys each one;
- a remote backend for every stack, through the synthesizer option `backend` ([cross-stack.md](cross-stack.md)).

The helpers are in `@cdktn/awscdk-backend/pipelines` (`bridge/src/pipelines.ts`). It has run in CodePipeline and
CodeBuild once (2026-12-18, us-east-1, Terraform 1.17.0 and OpenTofu 1.13.2): [pipelines-live-run.md](pipelines-live-run.md)
has what was tried and not tried, the defects found and fixed since, restarts, permissions and packaging.

## Example

`bridge/apps/h-pipeline.ts` (synthesize with `pnpm exec tsx apps/h-pipeline.ts <outdir> [terraform|tofu]`), shortened:

```ts
const app = new cdk.App({
  synthesisBackendBeta1: new CdktnSynthesisBackend({
    region: 'us-east-1',
    backend: (tf, stack) => new S3Backend(tf, { bucket: STATE_BUCKET, key: `pipeline-demo/${stack.stackName}.tfstate`,
      region: 'us-east-1', useLockfile: true }),
  }),
  // the floors of retainPolicy 'forget' (docs/removal-policy.md): the pipeline's artifact bucket is retained
  context: { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' } },
});
const pipelineStack = new cdk.Stack(app, 'PipelineStack', { env });
const source = pipelines.CodePipelineSource.connection('example-org/service', 'main', { connectionArn });
const pipeline = new pipelines.CodePipeline(pipelineStack, 'Pipeline', {
  selfMutation: false,
  synth: new pipelines.ShellStep('Synth', { input: source, commands: ['npm ci', 'npm install -g ./tools/aws-cdk-*.tgz', 'cdk synth'] }),
});
const common = {
  tool: 'terraform' as const,              // or 'tofu'; toolVersion defaults to 1.17.0 / 1.13.2
  additionalInputs: { src: source },       // the repository, for the tarballs in tools/
  cli: {
    installCommands: ['npm install -g ./src/tools/aws-cdk-*.tgz ./src/tools/cdktn-awscdk-engine-*.tgz'],
    plugin: '"$(npm root -g)/@cdktn/awscdk-engine"',
  },
};
TerraformDeployStep.addSelfUpdateWave(pipeline, { ...common, rolePolicyStatements: deployAccess([...]) });
const prod = new ServiceStage(app, 'Prod', { env });     // a cdk.Stage with an SQS queue and an S3 bucket
pipeline.addWave('Prod', {
  post: [new TerraformDeployStep('DeployProd', { ...common, pipeline, deploy: prod, rolePolicyStatements: deployAccess(['sqs', 's3']) })],
});
```

`deployAccess` is in the app: `s3BackendStatements(STATE_BUCKET, 'pipeline-demo/*')`, the six Cloud Control actions
and the given services' actions (Permissions, below). The CLI fork and `@cdktn/awscdk-engine` are not on npm, so
`cli.installCommands` and `cli.plugin` are required; here their tarballs are committed under `tools/` and reach the
step as the additional input `src`. Any other source works (an S3 object, a private registry). The engine is an
`npm pack` of `engine/`; the CLI fork must be bundled with its own `package` task, as `npm pack` of it is not
installable ([packaging](pipelines-live-run.md#packaging)).

## What is generated

Pipeline stages: `Source`, `Build` (`Synth`), `UpdatePipeline` (`SelfUpdate`), `Prod` (`DeployProd`), each step a
CodeBuild project with the pipeline's cloud assembly (the synth output) as its primary input. A step's buildspec:

- install: download `terraform_<v>_linux_<arch>.zip` from releases.hashicorp.com (or `tofu_<v>_linux_<arch>.zip`
  from the OpenTofu GitHub release), check it against that release's `SHA256SUMS`, unzip to `/usr/local/bin`; then
  `cli.installCommands`. `toolInstallCommands: []` skips the download for an image that has the tool.
- build: `cdk -a . deploy '<Stage path>/*' --require-approval=never --plugin <plugin>` (or the stacks given as
  `deploy: [stack, ...]`; the self-update step names the pipeline stack), plus `deployArgs`.
- environment: `TERRAFORM_BINARY_NAME=terraform|tofu` (the engine's binary), `TF_IN_AUTOMATION=1`, `CHECKPOINT_DISABLE=1`.

Other `CodeBuildStep` properties (`buildEnvironment`, `env`, `timeout`, `vpc`, `role`, `additionalInputs`, ...)
pass through. The CLI selects the Stage's stacks in the nested assembly and orders them by their dependencies, as
for `cdk deploy` at a terminal; the engine runs `init`, `plan`, `apply` per stack ([cli.md](cli.md)).

## Refusals

| What | When | Message points to |
|---|---|---|
| a Stage holding bridged stacks passed to `pipeline.addStage` or `wave.addStage` | at the `addStage` call | `TerraformDeployStep` |
| a `CodePipeline` with `selfMutation` on (the default) in a bridged stack | at synth | `selfMutation: false` and `addSelfUpdateWave` |
| a Stage or stack deployed by a `TerraformDeployStep` with the `local` backend | at synth | the synthesizer option `backend` |
| `addSelfUpdateWave` after another wave | at the call | add it first |
| empty `cli.installCommands` or `cli.plugin` | at the call | |

A Stage that is only in the same app as a pipeline synthesizes (it used to be refused). A pipeline whose waves hold
steps only, with `selfMutation: false`, synthesizes as before.

**How `addStage` is detected.** `addStage` runs `StageDeployment.fromStage`, which synthesizes the Stage at once and
builds CloudFormation actions from its stack artifacts. The synthesizer wraps `StageDeployment.fromStage` (once per
process, when the backend is created) and refuses a Stage that holds a stack bound to the bridge, before it
synthesizes. Limits: the wrapper is installed on the `aws-cdk-lib` that `@cdktn/awscdk-backend` resolves. The app
must share it, as the backend already requires; on another copy, aws-cdk's own "should contain at least one Stack"
error appears instead. A Stage holding only stacks with another synthesizer passes through.

**Why self-mutation is refused.** The generated `SelfMutate` step runs `npm install -g aws-cdk` and
`cdk -a . deploy <PipelineStack>` with the stock CLI, which sees no CloudFormation stack in the assembly.

## State

CodeBuild containers are ephemeral, so the engine's default `local` state would be lost after every build: every
deployed stack needs a remote backend, given by the synthesizer option `backend` (the one source of backend
configuration; cross-stack reads derive from it). The S3 backend with `useLockfile` needs Terraform or OpenTofu >=
1.10, hence the `targetVersions` above. The engine's workspace (`.cdk-engine/` under the step's working directory)
is new in every build: it runs `init` each time and records the backend in a fresh `.cdk-engine.json`. The state
bucket must exist before the first deploy; nothing here creates it.

**First deploy.** The pipeline does not exist until its stack is deployed once from a workstation with the CLI fork
and the same backend: `cdk deploy PipelineStack --plugin <engine>`. After that, pushes run the pipeline, and the
`SelfUpdate` step applies changes to the pipeline stack from the same state.

## Permissions

`rolePolicyStatements` is required and nothing is granted by default. The CodeBuild role deploys with its own
credentials (the engine assumes no deploy role), so it needs:

- the state: `s3BackendStatements(bucket, keyPattern)` returns `s3:ListBucket` on the bucket, `s3:GetObject`/`PutObject`
  on the state keys and `GetObject`/`PutObject`/`DeleteObject` on their `.tflock` files (S3 lock files; a DynamoDB
  lock table needs its own statement);
- Cloud Control: `cloudformation:CreateResource`, `GetResource`, `UpdateResource`, `DeleteResource`, `ListResources`,
  `GetResourceRequestStatus` (awscc calls Cloud Control with the caller's credentials);
- the actions of the services behind each resource (Cloud Control calls them as the caller), and `iam:PassRole` for
  roles handed to services;
- what cfncompat reads: `sts:GetCallerIdentity` (pseudo parameters), `ssm:GetParameter(s)` for SSM-typed parameters,
  `ec2:DescribeAvailabilityZones` for `Fn::GetAZs`, `lambda:InvokeFunction` for custom resources;
- assets, if any: writes to the bootstrap bucket and ECR repository ([cli.md](cli.md#assets)).

The self-update step deploys IAM roles and the CodeBuild projects of the pipeline, so its role can grant itself
more: treat it as an administrator of the pipeline's account, as CDK Pipelines' own self-mutation is. It also needs
`codepipeline:StartPipelineExecution` and `codepipeline:GetPipelineState` (the restart below) and `iam:PassRole`; the
calls CloudTrail showed are listed in [pipelines-live-run.md](pipelines-live-run.md#permissions-of-the-selfupdate-role).

## Ordering and changes to the pipeline

`addSelfUpdateWave` must be the first wave, so `SelfUpdate` runs after `Synth` and before every Stage deployment.
It applies the pipeline stack synthesized from the same commit. `CodePipeline` sets `restartExecutionOnUpdate`, and
the bridge emits `restart_execution_on_update = true` on `awscc_codepipeline_pipeline`. Through Cloud Control this
works as with CloudFormation: every update of the pipeline starts a new execution, and the running one is Cancelled
when its `SelfUpdate` ends; the new one runs the new structure from `Source`. Changes to CodeBuild projects alone do
not restart. So any value Cloud Control reads back differently from the configuration restarts the pipeline on
every run; the bridge writes the known ones in their read-back form ([restarts](pipelines-live-run.md#restarts)).

## Limits

- One run in AWS ([pipelines-live-run.md](pipelines-live-run.md)), with what it did not try. The read-back fix and
  the engine destroy fix came after it and have not been run against AWS.
- A failed create can leave a tainted resource whose refresh fails, blocking every later plan of that stack:
  `terraform state rm <address>` from a workstation (awscc behaviour).
- The synth step needs the forks too (aws-cdk-lib with the seam, cdktn, `@cdktn/awscc`, the backend; [README
  Prerequisites](../README.md#prerequisites)), vendored like the CLI. The stock CLI reports no stacks for this app (read
  from its code, not run; [cli.md](cli.md)): run the fork there as well.
- The tool download is checked against `SHA256SUMS` but the sums file's signature is not checked. Providers come
  from the registries at every `init`: a plugin cache or mirror is yours to add (`env`, `TF_CLI_CONFIG_FILE`).
- Cross-account and cross-region Stages: the step deploys with its own role's credentials into the account and
  region the provider configuration names; no role is assumed. Not tried.
- `CfnOutput`s of bridged stacks cannot feed `envFromCfnOutputs`: there are no CloudFormation outputs.
- Docker image assets need `buildEnvironment: { privileged: true }` on the step; not tried.

## Checks

- `bridge/probes-pipelines.ts` (in `run-probes.sh`; `evidence/probes/probes-pipelines.txt`): both `addStage` refusals,
  self-mutation, local state, the late self-update wave and a missing CLI install are refused; a Stage beside a
  pipeline and the full shape (self-update, a Stage on terraform, a stack on tofu) synthesize.
- `read-back-forms` (same file): the CodeBuild `EncryptionKey` alias as an ARN expression and the S3 source's
  `PollForSourceChanges` as `"false"`, the forms Cloud Control reads back.
- `evidence/pipelines/live-run.txt`: the run in CodePipeline and CodeBuild, summarised.
- `bridge/validate-pipelines.sh` (`evidence/pipelines/validate.txt`): those cases and app H pass `init -backend=false`
  and `validate` on Terraform 1.17.0 and OpenTofu 1.13.2.
- `evidence/pipelines/tool-install.txt`: the generated install commands for terraform 1.17.0 and tofu 1.13.2, run in
  `ubuntu:22.04` on arm64 and amd64: download, checksum, install.
- `evidence/pipelines/cli-ls.txt`: the CLI fork lists exactly `Prod/Service` for `'Prod/*'` and `PipelineStack` for
  the self-update selection on app H's assembly.
- `bridge/test/forks/pipelines.test.ts`: the step's input, install order, tool download, engine binary and selection;
  the empty selection; `s3BackendStatements`. The refusals are owned by `probes-pipelines.ts`.

Exceptions and their exit conditions: [debt-ledger.md](debt-ledger.md).
