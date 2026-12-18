# CDK Pipelines on Terraform: running it in AWS

What one run in CodePipeline and CodeBuild showed ([pipelines.md](pipelines.md)). Record:
`bridge/evidence/pipelines/live-run.txt`.

## The run

2026-12-18, one account, us-east-1, Terraform 1.17.0 in every step; OpenTofu 1.13.2 for the last two executions.
App H made runnable: an S3 source, a V1 pipeline with the self-update wave, a Stage `Prod` (an SSM parameter), later
a second wave `Extra` (an SQS queue), all state in S3 with `use_lockfile`. Providers from the public registries at
every `init`. The account inventory after the run equals the one before it.

Tried, all passing apart from the defects below: the first deploy of the pipeline stack from a workstation; the
execution started on creation; a change to the Stage; a new wave (the pipeline changes its own structure); a failed
apply (a reserved SSM name: the step fails with `EnginePartialApply`, later waves do not run); switching every
step to OpenTofu on state written by Terraform; destroy of the Stages and of the pipeline stack from a workstation.

Not tried: removing a wave; V2 pipelines, `QUEUED` or `PARALLEL` execution modes; connection (CodeStar) sources;
assets; cross-account Stages; narrowed IAM policies (the steps had service-wide `*` actions); lock contention
between steps; OpenTofu from the workstation.

## Defects found, and their state

- **Perpetual diff, endless restarts.** Cloud Control reads a CodeBuild `EncryptionKey` of `alias/aws/s3` back as
  `arn:aws:kms:<region>:<account>:alias/aws/s3`, and CodePipeline action `Configuration` booleans as strings
  (`PollForSourceChanges: false` as `"false"`). Every `SelfUpdate` plan had 4 in-place updates, and each pipeline
  update started a new execution: a chain stopped by hand. The run continued with `addPropertyOverride` workarounds.
  Fixed in the bridge since: it writes the alias as `arn:${partition}:kms:${region}:${account}:alias/...` from the
  pseudo parameters, and scalar `Configuration` values as strings (probe case `read-back-forms`). A second run
  the same day without the workarounds confirmed it: the plan after the first deploy had no changes, `SelfUpdate`
  reported "(no changes)" in both executions and no further execution started.
- **`cdk destroy` did nothing for a stack deployed only from CodeBuild.** The engine returned "destroyed" in 1 s when
  no local workspace existed, whatever the backend. Fixed since: only a local backend with no workspace and no
  state file is skipped; a remote backend is always initialized and planned (`engine/test/engine.test.js`). The
  second run destroyed the Stage stack from a workstation that had no workspace for it: 1 resource, 38 s.
- **A failed create blocks later plans** (awscc, not fixed here): the failed parameter stayed in state as tainted,
  and its refresh failed with the same AccessDenied, so the next execution's plan failed. Recovery from a
  workstation with the step's backend: `terraform state rm <address>`, then run the pipeline again.

## Restarts

The Cloud Control handler of `AWS::CodePipeline::Pipeline` (with `RestartExecutionOnUpdate`) calls
`StartPipelineExecution` on every update of the pipeline, with the credentials of the caller, here the `SelfUpdate`
role. The running execution is Cancelled when its `SelfUpdate` action ends, so its later stages never run; the new
execution starts from `Source` and runs the new structure. Updates of CodeBuild projects alone change nothing in the
pipeline and cause no restart. The new execution starts while the apply is still running (right after the pipeline
update, possibly before IAM policy updates later in the same apply); its `Source` and `Synth` took long enough that
this caused no failure here, but nothing orders the two.

## Permissions of the SelfUpdate role

In addition to [pipelines.md](pipelines.md#permissions): `codepipeline:StartPipelineExecution` and
`codepipeline:GetPipelineState` (the restart above) and `iam:PassRole` for the roles the pipeline and its projects
use. Observed in CloudTrail for an update adding a wave (observed calls, not a tested minimal policy): Cloud
Control `CreateResource`, `GetResource`, `UpdateResource`, `GetResourceRequestStatus`; `codepipeline:GetPipeline`,
`GetPipelineState`, `ListTagsForResource`, `UpdatePipeline`, `StartPipelineExecution`; `codebuild:BatchGetProjects`,
`CreateProject`, `UpdateProject`, `UpdateProjectVisibility`; `iam:CreateRole`, `GetRole`, `GetRolePolicy`,
`ListRolePolicies`, `ListAttachedRolePolicies`, `PutRolePolicy`; the `s3:GetBucket*` reads of the artifact bucket's
refresh; `sts:GetCallerIdentity`. A Stage step changing one SSM parameter: Cloud Control `GetResource`,
`UpdateResource`, `GetResourceRequestStatus`; `ssm:GetParameters`, `ListTagsForResource`, `PutParameter`;
`sts:GetCallerIdentity`.

## Packaging

- **CLI fork:** `npm pack` of `packages/aws-cdk` is not installable: it declares the monorepo's own packages at
  `^0.0.0`, which are not on npm. Bundle it with the package's own task instead, `npx projen package` in
  `packages/aws-cdk` (it runs `node-backpack pack --destination dist/js ...`): `dist/js/aws-cdk-0.0.0.tgz` (8.3 MB),
  no runtime dependencies.
- **Engine:** `npm pack` of `engine/`. **Backend:** built with `tsc`, packed without its `prepack` and
  devDependencies.
- **The app's `npm install`/`npm ci` needs `--legacy-peer-deps`** while `@cdktn/awscc` declares the peer
  `cdktn ^0.25.1` and the app uses the `0.26.0-awscdkbridge` fork.
- The source zip carrying the app and the tarballs was 62 MB (aws-cdk-lib 28 MB, `@cdktn/awscc` 24 MB).

## Operating notes

- **Artifact bucket:** CDK Pipelines creates it with `RemovalPolicy.RETAIN`, which the bridge records as a loss
  (destroy deletes it). Either way a destroy fails on a non-empty bucket: empty it first (20 objects here).
- **Time:** a typical deploy action takes about 63 s on `aws/codebuild/standard:7.0`, of which about 38 s is the
  Node.js 22 install for `runtime-versions`, 4 s the tool and CLI install, and 7-8 s a no-op deploy.
