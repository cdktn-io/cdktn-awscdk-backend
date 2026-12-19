# Current results

Paths starting with `evidence/` are under `bridge/`. The result files under `coverage/results-*/` name the development
branches each sweep ran on; those branches are not published.

- **Showcase:** all 8 variants synthesize. 16/16 pass `terraform validate` (1.17.0) and `tofu validate` (1.13.2).
  - Read-only plans in us-east-1 gave 29/40/29/9/13/13/9/7 resources to add and 0 errors. The TF counts include
    `terraform_data` interop demos (A to C) or a bridge-owned custom-resource response bucket (D to F).
  - Every CloudFormation property has a Terraform counterpart in all 8 (`evidence/showcase/compare-*.json`).
- **Probes:** every probe set gives its recorded outcome (`evidence/probes/`). Console evaluation on both tools:
  - 33/33 Conditions/Mappings cases match CloudFormation semantics;
  - 22/22 bridge-owned escaping cases are exact (`evidence/console-eval/`).
- **Coverage, upstream aws-cdk integ apps (v2.275.0), with the integ runner's feature flags and context:** **1,332 of
  1,493** (89.2%) pass synth + `terraform validate`; the stock CloudFormation synth succeeds for 1,486
  (`coverage/results-round3/round3.md`). With the harness's old default-flag context (`--context legacy`): 1,308 of
  1,443 baseline-OK. 80.2% of the stock templates equal the committed snapshots (54.4% under the old default-flag context).
- **Earlier sweeps (default flags), each against the one before it:** **756 of 1,493** (50.6%) synthesize through the bridge and pass
  `terraform validate`. 1,443 synthesize with the stock CloudFormation backend; the other 50 need env vars, lookups or
  fixtures and stay in the denominator. One more app passes after a fix made after that sweep.
  - Caveats: `validate` is schema-only. No integ app was planned or applied, and no CFN-vs-TF comparison was made for them.
  - Top blockers among the 687 baseline-OK apps that fail (first error / anywhere): cross-stack `Export`/`Fn::ImportValue`
    234 / 298; CloudFormation types absent from awscc (27 types, led by CodeBuild Project, CloudFront Distribution,
    Cognito UserPool) 238 / 279; `UpdatePolicy` 70 / 80; nested stacks 51 / 60; Docker image assets 46 / 48.
  - Details: `coverage/results-cond/`. Earlier runs: `results/` (665 passes) and `results-r1/` (715).
  - Nested stacks flattened: **775 of 1,493**, against 757 without flattening on the same fork build and environment (18 fixed, 0 regressed; `coverage/results-nested/`).
  - awscc with CloudFront Distribution, Cognito UserPool, CodeBuild Project and EKS Nodegroup lifted
    (`coverage/run-lift.sh`; these four types are in `cdktn-io/awscc`): **907 of 1,493** (132 fixed, 0 regressed;
    `coverage/results-lift/`). Schema-only: the lifted types are not exercised against AWS.
  - Cross-stack references (`coverage/run-crossstack.sh`, same providers as the lift run):
    **1,174 of 1,493** (267 fixed, 0 regressed; `coverage/results-crossstack/crossstack.md`). Cross-stack is no longer
    a first error; the top ones were then UpdatePolicy (70), CloudFormation types absent from awscc (78 over 23 types)
    and Docker image assets (48). 308 import edges in 284 apps, each with its producer in the manifest's dependencies.
  - UpdatePolicy mapping (`coverage/run-updatepolicy.sh`, same providers): **1,236 of
    1,493** (62 fixed, 0 regressed; `coverage/results-updatepolicy/updatepolicy.md`). With context
    `@cdktn/bridge:dropUnsupportedPolicies` (`--drop`): 1,248. Policies left as first errors: `ResourceSignal` 7,
    `AutoScalingRollingUpdate` 3, `AutoScalingInstanceRefresh` 1, `CodeDeployLambdaAliasUpdate` 1.
  - Docker image assets (`coverage/run-dockerassets.sh`, same providers): **1,281 of
    1,493** (45 fixed, 0 regressed; `coverage/results-dockerassets/dockerassets.md`). Of the 48 apps that failed on
    them, 45 pass and 3 show a later error. In all 48 apps with an image asset, the `dockerImages` entries equal stock's
    apart from `assumeRoleArn`.
  - Round-2 defects (`coverage/run-round2.sh`, same providers): **1,308 of 1,493**
    (27 fixed, 0 regressed; `coverage/results-round2/round2.md`): token map keys 21, Events::Rule Ref 5, FlowLog 1. The
    pipelines apps fail on the bridge's refusal of `aws-cdk-lib/pipelines`.
  - Round 3 (`coverage/run-round3.sh`): default flags **1,308** (0 fixed, 0 regressed
    against round 2); integ-runner flags and context **1,332** (27 pass only with them, 3 only without: an
    env-derived 9-digit account, a lookup under the harness's strict context, an awscc schema gap). With the flags, 29
    of the 30 ReplacingUpdate groups use launch templates (launch configurations under default flags).
  - RFC 009 update policy (`coverage/run-rfc009.sh`, the 89 Auto Scaling and policy
    apps only): **77** pass against 74 in round 3 (3 fixed, 0 regressed; `coverage/results-rfc009/rfc009.md`). The full
    sweep was not re-run.
  - RFC 008 signals (`coverage/run-rfc008.sh`, the same 89 apps): **84**, against 77
    (7 ResourceSignal apps fixed, 0 regressed; `coverage/results-rfc008/rfc008.md`). With `--drop`: 86, unchanged. The
    full sweep was not re-run.
- **Round-2 probes:** `bridge/probes-round2.ts` (15 cases, 4 of them for the `Events::Rule` name of 2026-12-18;
  outcomes before the round-2 fix in `evidence/round2/`), 28/28 `terraform validate` and `tofu validate`
  (`evidence/round2/validate.txt`); the 58 stacks of the 27 fixed sweep apps
  pass `tofu validate` too. Upstream repros: `evidence/round2/upstream-repros/`.
- **Retain probes:** `bridge/probes-retain.ts` (17 cases: eight removal-policy shapes, among them a bucket, a table, a
  custom resource and a retained nested stack, under each `retainPolicy`, and thirteen `targetVersions` shapes, seven
  below the floor (terraform 1.16.3, OpenTofu 1.12.4) that cdktn core rejects; `evidence/probes/probes-retain.txt`); 20/20 `terraform validate` (1.17.0)
  and `tofu validate` (1.13.2) of the 10 synthesized cases with their settings files (`evidence/retain/validate.txt`); `destroy = false` on `terraform_data` by
  release, through saved plans as the engine runs them (`evidence/retain/e2e-retain-forget.txt`).
- **Retain on the emulator (T1, 2026-12-17):** the tier synthesizes with `retainPolicy: 'record'`; under `forget`
  `corpus:aws-s3__test__integ.bucket-block-access` (cdktn image) fails its leftover check with 5 forgotten buckets on
  both tools. With the fix: the six named tests 12/12 (`retain-forget-default` also 2/2 on the cdktn image), the 11
  cdktn-image corpus apps with retained resources 22/22, 6 stock corpus apps 8/12 (the 4 failures known gaps). The
  whole tier was not re-run.
- **Docker image asset probes:** `bridge/probes-dockerassets.ts` (10 cases, each compared with a stock synth:
  manifest entries and image URI / repository expressions; `evidence/probes/probes-dockerassets.txt`); all 11 stacks
  pass `terraform validate` and `tofu validate` (`evidence/dockerassets/validate.txt`); `cdk-assets@4.8.0 ls` loads and
  lists every probe manifest without credentials (`evidence/dockerassets/cdk-assets-ls.txt`). Nothing built or pushed.
- **Aurora DSQL probe:** `bridge/probes-dsql.ts` (3 cases): every `AWS::DSQL::Cluster` property maps, `Ref` is
  `identifier`; 4/4 `terraform validate` and `tofu validate`. Sub-attributes of `EncryptionDetails` fail the synth (`evidence/dsql/`).
  Live on AWS (2026-12-14, Terraform 1.17.0): create in 79 s, outputs and the IAM grant match `aws dsql get-cluster`, second
  plan empty, destroy clean. The same on OpenTofu 1.13.2 (2026-12-16): create in 93 s, same checks, destroy clean
  (`evidence/dsql/live.txt`).
- **UpdatePolicy probes:** `bridge/probes-updatepolicy.ts` (60 cases, each with its expected outcome;
  `evidence/probes/probes-updatepolicy.txt`); the 38 that synthesize pass `terraform validate` and `tofu validate`
  against the `0.4.0-dev.rfc009` build (76 runs, `evidence/updatepolicy/validate.txt`). `e2e-replace-trigger.sh` applies the ReplacingUpdate shape on `terraform_data`
  stand-ins with both tools: re-plan empty, a launch-template data change replaces the group and its dependents
  create-before-destroy, the old group destroyed last (`evidence/updatepolicy/e2e-replace-trigger.txt`). No AWS.
- **Round-3 probes** (one case per finding of an independent review): `bridge/probes-round3.ts`, 24 cases that state what must
  hold and print PASS/FAIL. All pass (`evidence/probes/probes-round3.txt`); the bridge before the repair fails 22 of
  them (`evidence/round3/probes-round3.before.txt`; the 2 others are controls). Every stack of every case passes
  `terraform validate` and `tofu validate` (42 runs recorded in `evidence/round3/validate.txt`; 48 on the current probe set,
  which adds the case `region-option-fallback`). The qualifier cases compare the
  asset manifests (`files` and `dockerImages`) and the bucket, repository and key text with a stock synth.
- **Cross-stack probes:** `bridge/probes-crossstack.ts` (32 cases, 13 of them from an independent review round; `evidence/probes/probes-crossstack.txt`);
  every stack of every case, Stage assemblies included, passes `terraform validate` and `tofu validate` on its own
  (136 runs, `evidence/crossstack/validate.txt`). The sweep after that review round is unchanged at 1,174 (0 regressed).
  `e2e-remote-state.sh` applies the bridge's output and remote-state JSON on `terraform_data` stand-ins with the
  local backend, terraform and tofu: the consumer reads the producer's value through the emitted path, and a changed
  producer value shows in the consumer's next plan (`evidence/crossstack/e2e-remote-state.txt`). No AWS.
- **List-valued SSM parameter probes:** `bridge/probes-ssm-lists.ts` (6 cases); 12/12 `terraform validate` and `tofu
  validate` (`evidence/ssm-lists/`), where the bridge before the fix failed 8 of 10 runs and
  did not synthesize the pinned case. `aws-ssm/integ.list-parameter` now passes.

Dated results before the pipelines work: [results-history-1.md](results-history-1.md) (awscc 1.112.0, the rebase onto
v2.278.0, the CDK CLI path and its AWS run) and [results-history-2.md](results-history-2.md) (bindings, assets, awscc
1.112.1, the version floor, emulator 1.0.1163).

## 2026-12-10: stack tags through aws-cdk's tag managers

Stack tags are now set on each L1's own aws-cdk tag manager before the bridge resolves the L1, instead of being merged
by the bridge into a property named `Tags`. For a raw `CfnResource` the bridge builds a tag manager over the tag
property its awscc binding names ([known-limits.md](known-limits.md#stack-tags)). Inputs as in the [1.112.1 section](results-history-2.md#2026-12-09-cdktn-ioawscc-11121)
(`local-packages/` of that run), with the version floor of the section after it.

- **Probes:** 12 of 13 probe sets unchanged. `probes-fromcfn` gains 10 cases and `probes-nested` gains
  `stack-tags-chain`; every earlier line is unchanged, including `stack-tags` and `retain-tags-asset`. Against the
  bridge before this change the new cases show what moved:
  - Auto Scaling groups (L1 and raw): stack tags now carry `propagate_at_launch = true` (they had none); own tags keep
    their flag.
  - `UserPoolTags`, `HostedZoneTags`, `FileSystemTags` and the JSON tag map of an ApiGatewayV2 stage now get the stack
    tags. Before, they got none and no loss was recorded, apart from a "tags shape j" loss on the stage.
  - Raw `CfnResource`s (SQS list with a reference value, Auto Scaling group, SSM map) get the stack tags with their own
    tags winning, as before; a raw IAM managed policy (no tag property) gets nothing.
  - A tag removed on the resource stays removed, and a `Tags` replaced by `addPropertyOverride` gets no stack tags
    and a loss (both got them before).
  - A list of literal tags plus a deploy-time `Fn::If` item now synthesizes (it was an error). An item whose branches can
    set a stack tag's key, and tags given as one `Fn::If` (L1 or raw), are errors as before, with new messages.
  - `glue.CfnCustomEntityType` (untaggable) no longer records a loss.
  The probe outputs with tags (9 cases, including the four types above, the raw resources and the nested chain) pass
  `terraform validate` 1.17.0 and `tofu validate` 1.13.2.
- **Showcase:** all 8 variants and app G's `ifs-only`, `prod`, `dev` synthesize. C, D, D-flag, F and G are
  byte-identical. A (both variants) and B differ only in the order of the subnets' tag lists: now the tag manager's
  order, which is the CloudFormation template's (checked on B: all 16 tagged resources). E differs only in its two
  hosted zones, which get `hosted_zone_tags` (they had no stack tags). A, A-concrete, B and E pass both `validate`s.
- **Coverage** (`coverage/run-tagmanager.sh integ`, `coverage/results-tagmanager/`, run before the raw-resource tag
  manager, which no swept stack reaches): **1,386 of 1,517**, the same apps as the 1.112.1 sweep (no fixed or
  regressed app). One error message changed only in a token number. Of the 2,748 emitted stacks, 2,744 are
  byte-identical apart from the awscc version constraint and the integ assertions' time `salt`. The other 4 differ in
  asset hashes and assertion ids that also differ in the stock CloudFormation output of the same two runs
  (nondeterministic apps). No integ app has stack tags in its stock manifest, so the sweep does not exercise this change.

## 2026-12-10: the awscc provider class comes from @cdktn/awscc

The bridge configures awscc with `AwsccProvider` from `@cdktn/awscc` (cdktn-awscc branch `feat/provider-class`,
loaded through `awscc.ts` like the resource classes) instead of its own minimal provider class, and no longer derives the
version constraint from the stack's awscc classes: the package's default `">= 1.112.1, < 2.0.0"` is the same, and
`awsccVersion` still replaces it.

- **Output unchanged.** The showcase (`run-fromcfn.sh`, 8 synths) and `run-probes.sh` were run before and after the
  change with the same three tarballs: all 251 `cdk.tf.json` are byte-identical, every one with
  `required_providers.awscc` = `source = "cdktn-io/awscc"`, `version = ">= 1.112.1, < 2.0.0"` and a `provider.awscc`
  block holding only `region`. The 13 probe outcome lists match `evidence/probes/` before and after. Logs and
  manifests differ only in timings and stack-trace line numbers.
- `awsccVersion: '~> 1.112'` renders `version = "~> 1.112"`; `CDKTN_AWSCC_GENERATED` (a `generated/` tree) loads the
  provider class from that tree too.

## 2026-12-16: Docker image asset on AWS

The CLI fork at `seam/deployment-engine` 58eec105 with the engine and bridge of main (4d5b16a), us-east-1, local state,
caller credentials, an account that was already bootstrapped. App: a `DockerImageFunction` from
`DockerImageCode.fromImageAsset` (arm64 build and function, `public.ecr.aws/lambda/python:3.13`).

- **OpenTofu 1.13.2, awscc 1.112.1:** deploy 0 in 116 s: the CLI builds the image and pushes it to the bootstrap
  repository, then the engine creates the role and the function; invoking returns the handler's marker; a second deploy
  0 in 11 s with no build or push line and no changes; destroy 0 in 37 s. After deleting the pushed image and the log
  group Lambda created on the invoke, the inventory (functions, roles, repository images, bucket objects, log groups)
  equals the one taken before (`bridge/evidence/assets-live/tofu-image.txt`).
- **Terraform 1.17.0, awscc 1.112.0 (2026-12-09):** the same flow passed (deploy with the first push 384 s, invoke,
  second deploy without a push, destroy clean). Its logs were not kept; this line is the only record.
- **Not shown:** a second image version (update in place), a service other than Lambda pulling the image, publishing
  roles. Nothing removes the pushed image on destroy, as with CloudFormation.

## 2026-12-16: awscc is pinned exactly, `awsccVersion` is an override

`@cdktn/awscc` (cdktn-awscc PR #17, branch `feat/provider-class`) now generates `AwsccProvider` with CDK Terrain's own
provider generator, so the class behaves like every generated provider binding: it renders the exact version its
classes were generated from and has no `versionConstraint` config member. The bridge constructs it with `{ region }`
only and, when `awsccVersion` is set, applies
`addOverride('terraform.required_providers.awscc.version', awsccVersion)`, the same way as `cfncompatVersion`.

- Default `required_providers.awscc`: `source = "cdktn-io/awscc"`, `version = "1.112.1"` (was
  `">= 1.112.1, < 2.0.0"`). With `awsccVersion: '>= 1.112.1, < 2.0.0'` the earlier range is rendered again.
- A lock file or plugin directory holding awscc 1.112.0 still fails `init`, as with the floor. A later 1.x release
  no longer satisfies the default: using one needs `awsccVersion`.
- **Checks** (no AWS): `pnpm typecheck`, `pnpm build`, `pnpm test` (bridge 8 tests, 2 new in
  `test/provider-version.test.ts`; engine 25) pass. `run-probes.sh` matches the evidence for all 13 probe sets; the
  probe outcome lists record no provider versions. The showcase (`run-fromcfn.sh`, 8 synths) renders
  `version = "1.112.1"` in all 8 `cdk.tf.json`, and `validate.sh` passes 16/16 (terraform 1.17.0, OpenTofu 1.13.2);
  each lock file records awscc 1.112.1 with constraint `1.112.1`.

## 2026-12-17: CDK Pipelines on Terraform

`TerraformDeployStep` and the narrowed pipelines refusals ([pipelines.md](pipelines.md)), synthesized on the v2.278.0
fork, validated on Terraform 1.17.0 and OpenTofu 1.13.2. Not run in CodePipeline or CodeBuild; no AWS.

- **Probes** (`probes-pipelines.ts`): 8/8 as expected. Refused: a Stage given to `addStage` (pipeline or wave),
  `selfMutation` on, a deployed Stage on the local backend, the self-update wave after another wave, no CLI install.
  Synthesized: a Stage beside a pipeline (refused before), and the shape self-update, Stage on terraform, stack on tofu.
  `probes-round2.txt` changes only in the `pipelines-stage` message; every other probe set is unchanged.
- **Validate** (`validate-pipelines.sh`): init and validate pass for all 7 stack directories (the probe cases and app H) on both tools.
- **Tool install:** the generated commands install terraform 1.17.0 and tofu 1.13.2 with checksum in `ubuntu:22.04`
  on arm64 and amd64. **Selection:** the CLI fork lists `Prod/Service` for `'Prod/*'` on app H's assembly.

## 2026-12-18: CDK Pipelines run in AWS, and the fixes after it

One run in CodePipeline and CodeBuild, us-east-1, Terraform 1.17.0 (OpenTofu 1.13.2 for two executions), S3
state: [pipelines-live-run.md](pipelines-live-run.md), `evidence/pipelines/live-run.txt`. Ten executions (seven started, three by restarts, one of those stopped by hand): the
pipeline created, a Stage deployed and changed, a wave added, a failed apply on purpose, the steps switched to
OpenTofu, everything destroyed; inventories before and after equal. It passed only with two workarounds, for
defects fixed since (locally, not run against AWS):

- **Perpetual diff** (endless restarts): the bridge writes a CodeBuild `EncryptionKey` alias as the alias ARN and
  CodePipeline action `Configuration` scalars as strings, the forms Cloud Control reads back. Probe case
  `read-back-forms` (`probes-pipelines.txt`, now 9 cases; every other probe set unchanged); `validate-pipelines.sh`
  passes for all 8 stack directories on both tools. App H now sets `triggerOnPush` (a boolean `DetectChanges`).
- **`cdk destroy` a no-op** for a stack deployed only from CodeBuild: the engine skips only a local-backend stack
  with neither workspace nor state file (`engine/test/engine.test.js`).
- Not fixed (awscc): a failed create leaves a tainted resource whose refresh fails; recovery is `terraform state rm`.

## 2026-12-18: `AWS::Events::Rule` without `Name`

**Live failure.** Construct Hub deployed through the bridge (awscc 1.112.1, terraform 1.17.0, us-east-1): all 6
`awscc_events_rule` of the Hub stack failed at create. Cloud Control returned `InternalFailure: Cannot invoke
"java.lang.CharSequence.length()" because "this.text" is null`. None of the rules had a `Name`. A direct Cloud
Control `CreateResource` for `AWS::Events::Rule` succeeded with a `Name` (with and without tags) and failed the same
way without one. CloudFormation generates the name when the template has none; this type's handler under Cloud
Control does not. Of the stack's 32 other resource types, many of them unnamed, only the ECS capacity provider
association failed at create, for another reason (a required key awscc did not send). The run went on
with an app-side Aspect that named every rule `<prefix>-<logical id>`.

**Fix.** An `AWS::Events::Rule` without `Name` gets `<stack name>-<logical id>`, cut to 64 characters with a hash
ending, as a report loss ([other-mappings.md](other-mappings.md)). A given `Name`, literal or token, is kept. The
replacement consequence of a fixed name is in [known-limits.md](known-limits.md). No AWS.

- **Probes:** 4 new cases in `bridge/probes-round2.ts` (`events-rule-name-*`): unnamed rules on the default and a
  custom bus, a literal and a parameter `Name`, the same logical id in two stacks (one name cut to 64), a rule in a
  nested stack. Against the bridge before the fix the unnamed rules have no `name`. `run-probes.sh`: 12 sets the
  same, `probes-round2` regenerated with the 4 added lines (the 11 earlier lines unchanged).
- **Validate:** `validate-round2.sh`, 28/28 on terraform 1.17.0 and OpenTofu 1.13.2, the 10 new runs included.
- **Unit:** `bridge/test/physical-name.test.ts` (2 tests: the cut and its distinctness) on the forks and on stock dependencies.
- **Not shown:** a deploy with the bridge's own generated name. The live run used the workaround name, which has the
  same shape and characters but a different prefix.
