# awscdk-bridge-poc

A proof of concept: unmodified `aws-cdk-lib` constructs (L1 and L2) are synthesized to Terraform/OpenTofu JSON instead of
a CloudFormation template. The bridge runs through [cdktn](https://github.com/open-constructs/cdk-terrain), the
[`cdktn-io/awscc`](https://registry.terraform.io/providers/cdktn-io/awscc) provider (upstream `hashicorp/awscc` plus a
few carried patches, among them four lifted resource types) and the [`cdktn-io/cfncompat`](https://github.com/cdktn-io/terraform-provider-cfncompat) provider.

**This is a PoC, not a product.** There is no support, no stability promise and no release. Nothing here is published to
a package registry. The bridge **cannot run on stock aws-cdk-lib**: it needs an aws-cdk fork with a synthesis-backend
seam that is **not published** (see Prerequisites).

## Architecture in brief

- **Seam (aws-cdk fork).** `new cdk.App({ synthesisBackendBeta1: backend })` hands synthesis to a backend. The backend
  nominates the stack synthesizer, receives each construct's CloudFormation template fragment, and resolves references,
  intrinsics, conditions and pseudo parameters into its own values.
- **Bridge (`bridge/src`).** `CdktnSynthesisBackend` hosts one cdktn `TerraformStack` per aws-cdk `Stack` and, at synth:
  - turns each CloudFormation resource into a typed awscc class (`Cc*`, from the `@cdktn/awscc` generator), filled by
    `hydrateFromCfn`, which refuses unknown properties. The CloudFormation logical id stays the Terraform name.
  - decomposes types awscc models differently (e.g. `AWS::IAM::Policy` → one `awscc_iam_role_policy` with `for_each`
    over the roles) and maps `Custom::*` resources to `cfncompat_custom_resource`.
  - maps intrinsics to Terraform expressions and cfncompat provider functions (`sub`, `base64`, `cidr`, `condition_*`,
    `find_in_map`, ...), pseudo parameters and AZs to cfncompat data sources, an SSM-typed `CfnParameter` to
    `cfncompat_ssm_parameter_value` and other parameters to variables. Conditions and Mappings fold at synth when their
    inputs are known and become locals otherwise.
  - leaves file and Docker image assets to an aws-cdk asset manifest that `cdk-assets` publishes outside Terraform.
- **Interop and loudness.** `toCdk`, foreign-token resolution, `terraformStackFor`, `resourceFor` and `reportFor`
  (mappings, losses, warnings). Anything without a faithful mapping fails the synth with the construct path.

Output: `cdk.out/terraform/stacks/<stack>/cdk.tf.json`, plus `<stack>.assets.json` when the stack has file or Docker image assets.

## Repository layout

| Path | What |
|---|---|
| `bridge/src/` | the bridge: `backend`, `synthesizer`, `materialize`, `conditions`, `crossstack`, `carrier`, `interop`, `assets`, `bridge-data`, `index` |
| `bridge/apps/` | six showcase apps and the nested-stack app G (below) |
| `bridge/run.ts`, `run-fromcfn.sh`, `run-all.sh` | synth one app or all of them (`run-all.sh` also synthesizes the CloudFormation baseline) |
| `bridge/validate*.sh`, `plan*.sh` | offline `terraform`/`tofu validate`; read-only plan (needs AWS credentials) |
| `bridge/probes*.ts`, `run-probes.sh` | loudness, escaping, defect, Conditions/Mappings, nested-stack (`validate-nested.sh`, `eval-nested.sh`) cross-stack probes (`validate-crossstack.sh`, `e2e-remote-state.sh`), UpdatePolicy probes (`validate-updatepolicy.sh`, `e2e-replace-trigger.sh`), signal probes (`validate-signals.sh`), Docker image asset probes (`validate-dockerassets.sh`) and round-2 defect probes (`validate-round2.sh`) |
| `bridge/compare*.js`, `eval-*.{js,sh}`, `diff-fromcfn.js`, `plan-*.js`, `roundtrip-check.js`, `tree-diff.js` | CFN-vs-TF comparison, console evaluation, plan inspection |
| `bridge/gen/.gen/` | cdktn bindings for cfncompat (`cdktn get`, cfncompat 0.4.0-dev schema), checked in |
| `bridge/evidence/` | small recorded results: CFN-vs-TF comparisons, probe outcomes, console evaluations, validate logs, an awscc repro |
| `coverage/` | harness that runs the upstream aws-cdk integ apps through the bridge, plus result summaries (`results*/`) |
| `emulator/` | T1 tier: apply, re-plan, update and destroy against a local AWS emulator, with a guard that fails runs on emulated-but-empty resource types (`emulator/README.md`) |

## Prerequisites

All of these must be built locally. Three code dependencies are unpublished branches.

| Dependency | State | Where it goes |
|---|---|---|
| aws-cdk fork, branch `seam/synthesis-backend` (based on v2.275.0) | public at [cdktn-io/aws-cdk](https://github.com/cdktn-io/aws-cdk/tree/seam/synthesis-backend), not released. The bridge cannot run without it | build `aws-cdk-lib`, then `ln -s <fork>/packages/aws-cdk-lib bridge/node_modules/aws-cdk-lib` |
| cdktn core (cdk-terrain), branch `poc/awscdk-bridge-core3` on cdk-terrain `main` `504473757` | not published. Four bridge fixes are now on upstream `main` (#649 escaping, #650 number-list token tag, #651 dependsOn validation and `addDependsOn`, #652 `instanceFqn`). Six commits are still carried: foreign token resolver, lazy logical ids, aspects before prepare, prepare/render fixpoints, and two for hosted stacks. Tested at version string `0.26.0-awscdkbridge.3` | tarball at `local-packages/cdktn-0.26.0-awscdkbridge.3.tgz` |
| `@cdktn/awscc` generator (cdktn-awscc), branch `feat/published-awscc` (on `feat/awscc-lift`) | not published; tested at commit `3006612c` | its `generated/` at `bridge/awscc-generated`, its bridge data at `bridge/bridge-data/` |
| cfncompat provider 0.4.0 | unreleased (cfncompat PR #23); the bridge pins `0.4.0-dev` | plugin dir `plugins/` |
| awscc provider `cdktn-io/awscc` 1.111.0 | released on the Terraform registry and, since 2026-12-07, the OpenTofu registry | terraform: the registry; tofu: the scripts still use the plugin dir `plugins/` |
| Node 22, terraform 1.17.0, OpenTofu 1.13.2 | the scripts call them through [mise](https://mise.jdx.dev) | |

Setup, from the repository root:

1. **aws-cdk fork.** Build `aws-cdk-lib` (and `@aws-cdk/integ-tests-alpha` for the coverage harness) as described in
   aws-cdk's `CONTRIBUTING.md`, e.g. `npx lerna run build --scope=aws-cdk-lib --include-dependencies`.
2. **cdktn.** In cdk-terrain on `poc/awscdk-bridge-core3`, set `packages/cdktn/package.json` to version
   `0.26.0-awscdkbridge.3`, run `pnpm install`, then `pnpm build` and `pnpm package:js` in
   `packages/cdktn`. Copy `packages/cdktn/dist/js/cdktn@<version>.jsii.tgz` to
   `local-packages/cdktn-0.26.0-awscdkbridge.3.tgz`. The name without `@` matters: macOS `tar` cannot open the original
   name. The version string only shows up in the `//` metadata of `cdk.tf.json`. Since `.2` (cdk-terrain #555) each
   stack directory also gets `settings.tofu.json` (`required_version = ">= 1.7.0"`, from the `targetVersions` context
   `run.ts` and the coverage shim set) and the manifest a warning that `settings.tf.json` is not written.
3. **awscc classes and bridge data.** In cdktn-awscc on `feat/published-awscc`, run
   `ln -s <cdktn-awscc>/generated bridge/awscc-generated` (or copy it). Then run `pnpm install`, `pnpm schema:fetch`
   (`cdktn-io/awscc` 1.111.0 schema, from the Terraform registry) and `pnpm bridge-data <this repo>/bridge/bridge-data`.
4. **Providers.** Create `plugins/` in the `-plugin-dir` layout. Terraform runs take awscc from the Terraform registry
   and only cfncompat from `plugins/` (`bridge/providers.sh`, `coverage/harness.js` and `emulator/run.js` write a CLI
   config with a `filesystem_mirror` for `cdktn-io/cfncompat` and `direct` for the rest); tofu runs use `-plugin-dir`:
   - awscc for tofu only, from the `darwin_arm64` (or your platform's) zip of the
     [v1.111.0 release](https://github.com/cdktn-io/terraform-provider-awscc/releases/tag/v1.111.0), checked against its
     `SHA256SUMS`, as `plugins/registry.opentofu.org/cdktn-io/awscc/1.111.0/<os_arch>/terraform-provider-awscc_v1.111.0`;
   - cfncompat built from the PR #23 branch with `go build -ldflags "-X main.version=0.4.0-dev"`, installed as
     `plugins/<host>/cdktn-io/cfncompat/0.4.0-dev/<os_arch>/terraform-provider-cfncompat_v0.4.0-dev`.

   The scripts take another location from `PLUGIN_DIR` (an absolute path). Terraform downloads awscc on every `init`
   unless `TF_PLUGIN_CACHE_DIR` names a cache; warm it with one `init` before a parallel sweep.
   The bridge emits `source = "cdktn-io/awscc"` with `version = "~> 1.111"` (the `MAJOR.MINOR` of the bridge data;
   synthesizer option `awsccVersion` overrides it) and cfncompat pinned exactly.
5. **Node deps.** In `bridge/`, run `npm install` (not `npm ci`: your tarball's integrity differs from the lock file),
   **then** create the `aws-cdk-lib` symlink. A later `npm install` can remove it.

## Running

All commands run from `bridge/`. The scripts set `NODE_OPTIONS=--preserve-symlinks` so there is one copy each of
aws-cdk-lib, constructs and cdktn.

- **Showcase synth:** `./run-fromcfn.sh out out3` synthesizes all eight variants. For one app:
  `NODE_OPTIONS=--preserve-symlinks npx tsx run.ts <a..g> tf <outdir> [agnostic|concrete|flag|unpinned|ifs-only|prod|dev]` (`cfn` instead of `tf` gives the CloudFormation baseline).
- **Validate (offline):** `./validate.sh out/b b` (apps A to C) and `./validate3.sh out3/e e` (apps D to F, with assets).
- **Plan (read-only, needs AWS credentials in the environment, `AWS_REGION` defaults to `us-east-1`):**
  `./plan.sh out/b b [terraform|tofu]`. App D's imported bucket name comes from `BRIDGE3_IMPORTED_BUCKET`, and app E's
  zone name from `BRIDGE3_PARENT_ZONE`. Both have placeholders.
- **Probes:** `./run-probes.sh` runs every probe set and diffs it against `evidence/probes/`.
  `./eval-conditions.sh src` and `./eval-canon-probes.sh src` evaluate the renderings in `terraform console` and
  `tofu console`.
- **Emulator apply tier (T1):** `node emulator/run.js --tool both all` after `emulator/setup.sh`; see `emulator/README.md`.
- **Coverage harness:** set `COV_FORK=<aws-cdk fork>` and run `bash ../coverage/run-all.sh` (8 workers, 120 s per app,
  about 20 minutes). Both the stock and the bridge synth get the context and environment aws-cdk's integ runner uses
  for its snapshots (`coverage/integ-context.js`: the repository's `integ.context.json` feature flags, `set-context`
  pragmas, the lookup dummies when the snapshot enables lookups, `CDK_INTEG_*`); `--context legacy` keeps the old
  default-flag synth. `coverage/run-round3.sh legacy|integ` runs one full sweep per mode. No AWS: credentials are stripped and providers are only validated. Then `classify.js` and
  `summarize-all.js` write `results/summary.json` and `results/tables.md`. `run-r1.sh` and `run-cond.sh` repeat the
  sweep into separate dirs and compare against the previous run's `all*.json`, which is not committed.

| App | What it builds | CFN → TF resources |
|---|---|---|
| A `a-vpc` | `ec2.Vpc`, 3 subnet groups, 1 NAT; env-agnostic (`Fn::GetAZs`) and concrete (3 AZs, context pre-filled) | 27 → 29, 38 → 40 |
| B `b-grant` | Vpc, `s3.Bucket`, `ec2.Instance` (AL2023 AMI via SSM parameter), `bucket.grantRead(instance)` | 27 → 29 |
| C `c-sfn` | Step Functions: LambdaInvoke, Choice, Parallel(SQS, DynamoDB), Succeed, Fail | 7 → 9 |
| D `d-notifications` | S3 notifications through `Custom::S3BucketNotifications`; owned and imported bucket; `flag` variant | 12 → 13 |
| E `e-zone-delegation` | `CrossAccountZoneDelegationRecord`: core `CustomResourceProvider` with a file asset | 8 → 9 |
| F `f-asset-provider` | `cr.Provider` with a Lambda from `Code.fromAsset`, `CustomResource` attributes as outputs | 6 → 7 |
| G `g-nested-conditions` | two `NestedStack`s, six conditions on nested parameters fed by one root parameter; variants `unpinned`, `ifs-only`, `prod`, `dev` | flattened |

## Nested stacks (flattened)

A `NestedStack` is not a separate template or module. The seam binds it to the bridge's synthesizer (`stack.nested`
true), and its root's synthesize renders the whole group into the root's one `cdk.tf.json`:

- **Names.** A nested resource is `<Names.uniqueId(nested)>_<logical id>` (also its locals, `pseudo` data source and
  decomposed resources). Names are kept apart by that prefix plus a duplicate-address check that fails loudly: contrived
  logical ids can still clash (a top-level `AWS::IAM::Policy` whose logical id is the nested prefix decomposes into the
  same address as a nested `RolePolicy` named `Roles`), and the synth then fails naming both paths.
- **Parameters and outputs disappear.** A nested parameter is the expression its parent passes (`referenceto…` or a
  user `parameters` prop), read in the parent's frame; one the parent does not pass is its `Default`, a constant.
  A list type (`CommaDelimitedList`, any `List<...>` such as `List<AWS::EC2::Subnet::Id>`) splits the passed text, as at
  top level, where its variable is `list(string)`. `GetAtt <CfnStack>.Outputs.X` is the child's expression for X. No
  variable or output is emitted for either. A nested output whose `Condition` is deploy-time is dropped (a loss in the
  child's report) unless something reads it; a read is a synth error.
- **Conditions.** A condition on a nested parameter folds when the parent's value is known at synth: a pinned root
  parameter (`@cdktn/bridge:parameterValues`) decides nested conditions, including resource `Condition`s. Unpinned,
  an `Fn::If` becomes a local over the root variable; a resource `Condition` stays a synth error (no `count`).
  A pin names a top-level parameter; a pin on a nested parameter's name is ignored with a warning.
- **The `AWS::CloudFormation::Stack` resource** is not emitted. Its `DependsOn` applies to every resource of the
  nested stack (and theirs); a `DependsOn` on it waits for all of them (none when it has no resources). Its
  `DeletionPolicy` `Retain` is applied to its resources (`retainPolicy`), `Snapshot` only to types that support it
  (a loss for the others). Its `UpdateReplacePolicy` governs only the stack resource: a loss, not inherited.
  `TimeoutInMinutes` is a loss; literal `NotificationARNs` feed the child's
  `AWS::NotificationARNs`; a `Condition` on it removes the whole nested stack (decided at synth).
- **Pseudo parameters.** Account, region, partition and URL suffix are the root's. `AWS::StackName` is
  `<parent stack name>-<CfnStack logical id>` (CloudFormation adds a random suffix: a stated divergence). A name longer
  than 128 characters is cut and ends in `-<8 hex>`, a hash of the whole name, so it never exceeds 128 and stays
  deterministic; a nested stack inside it starts from the cut name.
  `AWS::StackId` is cfncompat's deterministic ARN for that name, so `Ref <CfnStack>` and `nested.stackName` read from
  the parent agree with the child. A custom resource in a nested stack gets the nested stack id.
- **Tags, assets.** A nested resource gets the stack tags of its ancestors, then the CfnStack's `Tags`, then its own
  stack's tags. Nested file and image assets go to the root's asset manifest. `tree.json` has the same paths and construct types as stock.
- A `CfnStack` the app builds itself (with its own `templateUrl`) is not a nested stack: it stays an
  `awscc_cloudformation_stack`, and the bridge report warns that CloudFormation is in the deploy path for it. awscc
  requires `stack_name`, which the CloudFormation type lacks: the bridge sets it by the rule above (a loss in the report).

## Cross-stack references

Between top-level stacks of one app, design B1 (`terraform_remote_state`):

- **Producer.** Every `Export` (a `CfnOutput` with `exportName`, `exportValue`, and the `ExportsOutput…` exports
  aws-cdk generates for a reference) is a Terraform output of the producer's root module; an `Export` inside a
  flattened nested stack is one too (`<prefix>_<lid>`). Outputs aws-cdk generates for a reference (`Exports/Output…`,
  a weak reference's `Publish/Output…`) carry the logical id and export name **stock aws-cdk gives them**
  (`ExportsOutputRefBucket239F7DF2`), recomputed with aws-cdk's own formula from the CloudFormation form of the
  reference; without that they would embed the bridge's internal reference rendering. Plain outputs are unchanged.
- **Consumer.** `Fn::ImportValue` of an export of another stack in the app, and `Fn::GetStackOutput` (weak
  references), read `data.terraform_remote_state.<producer>.outputs.<output>`, one data source per producer. Lists
  round-trip as in CloudFormation: aws-cdk joins with `||` on export and splits on import, the bridge renders both.
- **Scope.** As in CloudFormation, export names and stack names are matched among the app's stacks in the **same
  account and region** (an env-agnostic account matches any; `Fn::GetStackOutput` uses its `Region`). So one Stage
  per environment can export the same names. The same name twice in one account and region is a synth error naming
  both outputs. Export and import names built from tokens the bridge knows at synth (`Fn.join`/`Fn.sub` over
  `AWS::StackName`, region, account, pinned parameters) are folded; an export name only known at deploy (it refers
  to a resource) is still an output, with a warning that no stack can import it by name.
- **Backend.** The synthesizer option `backend: (tf, stack) => TerraformBackend` creates each stack's backend
  (default: `LocalBackend` with `path: terraform.tfstate`). The remote state is derived from the producer's backend
  element: `local` paths (and `workspace_dir`) are rebased from the producer's stack directory to the consumer's
  (`../<producer>/terraform.tfstate`); `s3` uses cdktn core's derivation (bucket, key, region, ... copied). Any
  other backend is a synth error naming it.
- **Sensitive.** An output is `sensitive` only when its value refers to a `NoEcho` parameter (Terraform requires
  it), and the consumer reads it through `sensitive()` (remote state drops the mark). Other exports are plain, as
  CloudFormation exports are: plans show the imported values. cdktn core marks every cross-stack output sensitive.
- **Order and metadata.** aws-cdk's stack dependencies become cdktn stack dependencies, so
  `cdk.out/terraform/manifest.json` lists them per stack, next to a new `imports` list (`producer`, `output`). The
  bridge report has `exports`, `imports` and `importValues`. An import whose producer aws-cdk did not record as a
  dependency (a literal `Fn.importValue`) gets one in the Terraform manifest, with a warning. A literal import of an
  export made in another Stage's assembly cannot be a dependency of this manifest: its `imports` entry carries
  `manifest`, the relative path to the producer's Terraform manifest, and the report warns to deploy that Stage first.
  Mutual imports (A imports B's export, B imports A's) are a bridge error naming both exports. Remote-state names
  that would collide (`Prod.Data`, `Prod_Data`) get a short hash suffix. No in-use guard: a stale output across
  states is the state layer's concern.
- **External exports.** `Fn::ImportValue` of a name no stack of the app exports is a synth error naming it, unless
  context `@cdktn/bridge:importValues` gives the value: `{"<export name>": "<value>"}` (a synth-time constant).
- **Not supported.** Cross-account references (aws-cdk asks the synthesizer for a CloudFormation execution role:
  a bridge error). Cross-region strong references keep working through aws-cdk's SSM writer/reader custom
  resources; cross-region weak ones read the state of the producer in that region like any weak reference. A
  reference across Stages stays aws-cdk's own error. The consumer must be able to read the producer's whole state.
- **cdktn core workarounds.** Core's `crossStackReference` refuses hosted stacks and `LocalBackend.getRemoteStateDataSource`
  uses the path verbatim; the bridge builds the outputs and data sources itself (`bridge/src/crossstack.ts`).

## UpdatePolicy and CreationPolicy

Cloud Control updates a resource in place and has no way to carry a CloudFormation policy. The bridge maps what it can
(`bridge/src/policies.ts`, `materialize.ts`), the rolling policies through cfncompat's
`cfncompat_autoscaling_update_policy` (cfncompat RFC 009), and records every gap in the report's `losses`:

- **Policy values** are read as CloudFormation applies them: an `Fn::If` decided at synth (around the whole attribute,
  a key or a field) is its branch, `AWS::NoValue` removes it, and `WillReplace` / `IgnoreUnmodifiedGroupSizeProperties`
  are synth-time booleans (`true`, `false`, or that text in any case), through pinned parameters
  (`@cdktn/bridge:parameterValues`), nested parameter defaults and a concrete env's pseudo parameters. A deploy-time
  value there, or a deploy-time `Fn::If` around a policy or key, is a synth error naming its inputs. A deploy-time
  `EnableVersionUpgrade` / `UseOnlineResharding` is a loss (it may be false). aws-cdk capitalizes the keys of a token in
  `cfnOptions.updatePolicy`; an `addOverride` of a whole policy merges beside the L2's keys: both are read as stock
  renders them.
- **`AutoScalingScheduledAction`** (aws-cdk sets it on every Auto Scaling group): nothing is emitted or recorded. When
  an `AWS::AutoScaling::ScheduledAction` targets the group, the group gets `ignore_changes = [min_size, max_size,
  desired_capacity]` and a loss (a size edit in the template is not applied either). Found: a reference to the group
  (also through `Fn.join`), a literal name equal to the group's literal `AutoScalingGroupName`, an action in a flattened
  nested stack (traced through nested parameters and outputs), and an action in another stack of the app (traced
  through the import to the producer's output; the group's stack records the loss, the action's stack a warning).
- **`AutoScalingReplacingUpdate` `WillReplace: true`**: the group gets `create_before_destroy` and `replace_triggered_by`
  a `terraform_data` (`<group>_ReplaceTrigger`) whose input is the replacement triggers present: `LaunchConfigurationName`,
  `LaunchTemplate`, `VPCZoneIdentifier`, `PlacementGroup` (see "ReplacingUpdate trigger" below). Lifecycle hooks, warm
  pools, scaling policies, scheduled actions and ECS capacity providers of the same module (nested stacks included) whose
  createOnly property refers to the group get `create_before_destroy`. A group with an explicit `AutoScalingGroupName`
  gets a warning instead: a replacement fails at apply with AlreadyExists, as in CloudFormation (ruling Q8). A
  capacity provider with an explicit `Name` replaced with the group is still a synth error. Loss: the old group is
  destroyed without waiting for signals or capacity on the new one, and a failed apply leaves it deposed instead of
  rolling back to it. A group
  with a `MixedInstancesPolicy` gets a second loss: the policy's launch template is not a trigger (CloudFormation
  documents only the four properties above; its behaviour on a mixed-policy change is unverified).
- **`EnableVersionUpgrade`** (OpenSearch domain), **`UseOnlineResharding`** (ElastiCache replication group): nothing is
  emitted; Cloud Control always updates in place, so when the policy is absent or false a loss says that CloudFormation
  would replace the resource.
- **`AutoScalingRollingUpdate`, `AutoScalingInstanceRefresh`** → `cfncompat_autoscaling_update_policy`
  (`<group>_UpdatePolicy`), wired as cfncompat's RFC 009 example: `auto_scaling_group_name` from the group, `triggers`
  over CloudFormation's roll-trigger list (RollingUpdate: launch configuration, launch template, subnets, placement
  group; InstanceRefresh: launch template, mixed instances policy, subnets, availability zones and zone ids, placement
  group; `""` when absent), the launch template hashed as `sha256(jsonencode([id, launch_template_data]))`.
  - With a launch template or mixed instances policy (mode B) the resource gets it as the desired configuration
    (`launch_template` without `version` for `GetAtt LatestVersionNumber`, a literal number as is;
    `mixed_instances_policy_json` with those versions removed, each field in the Auto Scaling API's JSON type:
    numeric and boolean text become numbers and booleans, numbers in string fields become text) and the group gets
    `ignore_changes = [launch_template, mixed_instances_policy]`. `$Latest`, `$Default`, an unset version, `GetAtt
    DefaultVersionNumber` and a same-stack template whose `ImageId` is an SSM alias (`resolve:ssm:`, Auto Scaling
    refuses AutoRollback for it) are synth errors. A launch configuration rolls in mode A (no desired configuration,
    no rollback, a loss).
  - The resource's create rolls nothing, so a policy added to a deployed group in the same apply as a template
    change leaves the group on its old template until the next change (mode B: the group ignores it), and a deployed
    launch-configuration group moved to a launch template drops `launch_configuration_name` without taking the
    template (apply outcome unverified). Both are in the mode A / mode B loss: apply the policy first, then the change.
  - RollingUpdate maps `MaxBatchSize`, `MinInstancesInService`, `PauseTime`, `SuspendProcesses`; InstanceRefresh maps
    `Strategy` and every preference. Unknown fields are errors.
  - Refused at synth: `WaitOnResourceSignals: true` and `MinSuccessfulInstancesPercent` (cfn-signal, cfncompat RFC
    008), `MinActiveInstancesPercent` (no faithful translation, open tracking item 2), RollingUpdate with
    InstanceRefresh, InstanceRefresh with `WillReplace: true`. `WillReplace: true` with RollingUpdate replaces (it takes
    precedence, as in CloudFormation) and warns. A RollingUpdate on a mixed instances policy group also triggers on the
    policy (a loss): CloudFormation's RollingUpdate trigger list lacks it, and the group ignores it.
  - Resources of the same stack that refer to the group, a `DependsOn` on it and outputs reading it get `depends_on`
    the update policy, except what the policy itself depends on (an alarm in `AlarmSpecification` that also
    `DependsOn` the group waits for the group only: a cycle otherwise).
  - Version: no released cfncompat has the resource, and there is no generated binding for it. The bridge emits it as a
    plain `TerraformResource` with the exact type name (`src/update-policy.ts`) and pins cfncompat `0.4.0-dev.rfc009` in
    the stacks that emit it (the `cfncompatVersion` option wins). Build it from the cfncompat RFC 009 branch with
    `go build -ldflags "-X main.version=0.4.0-dev.rfc009"` into the plugin dir beside cfncompat 0.4.0-dev
    (copies or file symlinks; terraform does not follow a symlinked provider directory).
- **Every awscc Auto Scaling group gets a warning**: in-place updates of the group fail at apply today (the Cloud
  Control handler refuses the `SuspendedProcesses` it reads back; hashicorp/terraform-provider-awscc#3440). The update
  policy's own template switch does not go through Cloud Control.
- **Errors naming the planned cfncompat resource**: `CodeDeployLambdaAliasUpdate`
  (`cfncompat_codedeploy_lambda_alias_update`, cfncompat RFC 008); `StartFleet` has none planned. `CreationPolicy` and
  the WaitCondition types are mapped (Signals below). A resource with a supported and an unsupported policy fails on the
  unsupported one. Context `@cdktn/bridge:dropUnsupportedPolicies: true` drops them instead, one loss each. A key
  CloudFormation does not define for the type is always an error.

### ReplacingUpdate trigger

CloudFormation replaces the group when a trigger property's resolved value changes; Terraform compares the trigger at
plan, when values that come from a resource being created or updated may be unknown, and an unknown counts as a change.
So the trigger holds only what is known at plan and changes when the property would: literal text, parameters, pseudo
parameters, data sources (SSM parameters are read at plan) and other stacks' outputs by value; a resource of the same
module by its `id`; a custom resource by the text of the reference; a launch template version
(`GetAtt LatestVersionNumber`/`DefaultVersionNumber`) by `sha256(jsonencode({id, data}))` over the template's
CloudFormation `LaunchTemplateData` rendered the same way. awscc plans every computed attribute (`id` included) from
state, so `id` is unknown exactly when that resource is created or replaced. `latest_version_number` is planned as the
old value, so it cannot stand for a change.

- **Replaces when CloudFormation would:** a literal or parameter change in the template data or subnets, a new AMI from
  the SSM parameter, a referenced resource replaced (security group, instance profile, cluster, subnet), the launch
  template itself replaced.
- **Misses (false negatives):** an in-place update that changes a referenced attribute's value (a configurable
  attribute such as an `AWS::SSM::Parameter` `Value` read by `GetAtt`), and any change of a custom resource's output
  (or its replacement); both reach the launch template, which gets a new version the group uses for new instances only.
- **Over-triggers (false positives):** a referenced resource replaced while the value the template reads comes out the
  same (a named queue replaced under the same name), and a data source that is itself unknown at plan.
- `bridge/e2e-replace-identity.sh` shows it on `terraform_data` stand-ins with terraform and tofu: re-plan empty; a custom
  resource whose output is unknown at plan and resolves unchanged updates the launch template only (the previous
  trigger replaced the group and five dependents); a replaced security group and a user-data change replace the group
  and its dependents (`bridge/evidence/round3/e2e-replace-identity.txt`).

## Signals (CreationPolicy, WaitCondition)

`bridge/src/signals.ts` and `StackBridge.prepareSignals` map cfncompat RFC 008. Signal stacks pin cfncompat
`0.4.0-dev.rfc008`, an unreleased build from the RFC 008 branch that also carries RFC 009 (built like the RFC 009 one;
`PLUGIN_DIR` must hold it).

- **Mapped:**
  - `CreationPolicy.ResourceSignal` on `AWS::EC2::Instance` and `AWS::AutoScaling::AutoScalingGroup` becomes
    `cfncompat_wait_condition_handle` `<lid>_SignalHandle` plus `cfncompat_wait_condition` `<lid>_Signal`, with
    `target`, `signal_count` and `timeout` in seconds. `AutoScalingCreationPolicy.MinSuccessfulInstancesPercent`
    becomes `target.min_successful_instances_percent` (passed through).
  - The L1 `WaitConditionHandle`/`WaitCondition` map 1:1. `Ref` of the handle is its `url`, and an output with it is
    sensitive. `GetAtt Data` is `data`. A WaitCondition with a CreationPolicy gets an implicit handle.
- **User data rewrite:** Linux shell only. The bridge rewrites the instance's `UserData`, or the launch template's or
  launch configuration's.
  - `cfn-signal ... --stack <this stack> --resource <lid>` becomes `cfn-signal <kept options> '<handle url>'`.
  - `cfn-init ... --resource <lid>` reads `/var/lib/cfncompat/<lid>.json`, which a quoted heredoc writes just before it
    from the resource's `AWS::CloudFormation::Init` metadata (jsonencode). The metadata is inlined only (ruling
    2026-12-05).
  - User data that would exceed 16,384 bytes after the rewrite is a synth error naming the resource and the size. The
    count is the literal bytes, plus 2,048 per URL, plus the metadata as Terraform will encode it. A deploy-time value
    (in the metadata or the user data) counts its literal text (the pieces of a join or `Fn::Sub`) and 0 bytes for the
    rest; the report lists how many such values a holder has (`userDataUnknown`), and within 1 KB of the limit they
    add a warning.
  - Lines naming a resource that is not a signal target are left unchanged, with a warning (the EKS corpus lines).
  - User data the rewrite cannot parse (`Fn::Sub`, as in CloudFormation templates and `CfnInclude`, or a helper inside
    MultipartUserData) is attributed by the `--resource`/`-r` words in its text. Naming a signal target refuses that
    target; naming neither a target nor a resource with Init metadata leaves it unchanged with a warning.
- **Ordering:** whatever references the target, depends on it or outputs it gets `depends_on` the wait. The target's
  own inputs do not, so there is no cycle. A flattened nested stack counts as one resource, as in CloudFormation. If
  its parameters read the target, or it `DependsOn` the target, every resource in it waits. A resource or output that
  reads one of its outputs, or `DependsOn` it, waits for every signal inside it.
- **The handle's `generation`:** a sha256 of the target's create-only properties (awscc 1.109.0, unchanged in 1.111.0). A property that
  depends on the user data holding the handle URL is left out, as a recorded loss (see Timeouts).
- **Bucket:** a versioned bucket per top-level stack (nested stacks use their root's),
  `awscc_s3_bucket.cfncompat_signals`, separate from the custom-resource response bucket (ruling 2026-11-13). Option
  `signalBucket` uses an existing versioned bucket for every handle instead (probe `signal-bucket-option`).
- **Timeouts:** `expires_in` is always 604800 and a `Timeout` outside 1-43200 s is a synth error. So a wait created
  with its handle passes the provider's URL-expiry pre-check with at least 6.5 days to spare, unless Terraform signs with
  temporary credentials that expire sooner. The URL is signed once, when the handle is created. A wait re-created without
  its handle is checked against that old expiry, so it fails from 7 days minus its timeout after the handle's creation,
  until the handle is replaced (`terraform apply -replace=<handle>`). That happens on a re-apply after a failed or
  timed-out wait, on a ReplacingUpdate replacement of a group (the new group's name changes `target.id`, while the
  handle has no generation: the group's create-only properties are unset, and the launch configuration or template
  holds the URL, so it would be a cycle), and on an instance replaced through a create-only property left out of the
  generation. Each case is a recorded loss.
- **CDK's grant stays:** CDK's `cloudformation:SignalResource`/`DescribeStackResource` grant is inert and left in place.
- **Refused:**
  - Windows user data and MIME or cloud-config user data.
  - Lines the lexer cannot prove are commands: continuations, an earlier heredoc, substitutions, redirections, an
    unknown option, a non-literal `--resource`, or another stack.
  - A target with no line ("nothing signals").
  - A non-ISO or deploy-time timeout, or `Count` < 1.
  - `AutoScalingCreationPolicy` without `ResourceSignal`.
  - `Ref` of a WaitCondition, and a WaitCondition with both a CreationPolicy and a `Handle`.

  `--drop` turns a refused target into a loss. A refused line tied to no target (a non-literal `--resource`, the
  cfn-init line of a resource that is not a target) stays as written, with a warning, as it did before RFC 008. A
  target left without a rewritten line is then dropped as "nothing signals". The 16 KB error stays. The
  rolling-update signal fields and `CodeDeployLambdaAliasUpdate` stay refused with their existing messages.
- **Evidence:**
  - `bridge/probes-signals.ts` has 57 cases (33 synthesize). All 33 pass `terraform validate` 1.17.0 and `tofu
    validate` 1.13.2 (`validate-signals.sh`, `evidence/signals/validate.txt`, with a negative control). The probe
    line includes the losses, warnings and user-data sizes of flattened nested stacks.
  - Sweep: `coverage/results-rfc008/rfc008.md`.
  - Emulator: not covered yet (`emulator/README.md`).

## Assets

Uploading is the asset pipeline's job, never a Terraform resource (`bridge/src/assets.ts`, the synthesizer's
`addFileAsset` / `addDockerImageAsset`). The bound synthesizer records each asset in a standard asset manifest
(`<artifactId>.assets.json`, aws-cdk's `AssetManifestBuilder`) and returns the location stock gives the construct:

- **Same as `DefaultStackSynthesizer`:** the entry's source (directory or executable; build args, contexts, secrets,
  ssh, target, file, network mode, platform, outputs, cache options), the asset id (`<assetName>-<hash>` when named),
  the destinations (bootstrap bucket `cdk-<qualifier>-assets-<account>-<region>`, object key = hash; bootstrap ECR
  repository `cdk-<qualifier>-container-assets-<account>-<region>`, image tag = `<dockerTagPrefix><hash>`), the
  `region` when the stack's is concrete, and the location expressions (image URI
  `<account>.dkr.ecr.<region>.<urlSuffix>/<repository>:<tag>`).
- **Different, as `CliCredentialsStackSynthesizer`:** no `assumeRoleArn` (publishing uses the caller's credentials), so
  the destination key's hash suffix differs; no bootstrap-version check; no template file entry (there is no
  template). Executable file assets are refused; executable image sources (`TarballImageAsset`) are supported.
- **Rendering:** account and region are specialized when the stack env is concrete; otherwise the placeholders stay in
  the manifest (cdk-assets fills them from its credentials) and the location becomes `provider::cfncompat::sub` over
  the `cfncompat_pseudo_parameters` data source (account, region, URL suffix). Publish in the provider's region.
- Options: `assetsBucketName`, `imageAssetsRepositoryName`, `bucketPrefix`, `dockerTagPrefix`, `qualifier`, with
  `DefaultStackSynthesizer`'s precedence and specialization: the qualifier is the option, else the stack's context
  `@aws-cdk/core:bootstrapQualifier` (`cdk.json`; read when the stack is constructed), else `hnb659fds`; `${Qualifier}`
  and a concrete env's account and region are filled into names and prefixes. No role ARN or bootstrap-version SSM
  parameter is written (no publishing role, no version check). A nested stack's assets go to its root's manifest. The
  deprecated `DockerImageAsset.repositoryName` changes only the hash, as in stock.

## Token object keys, CfnJson, Events::Rule Ref, pipelines

- **Token object keys.** `Stack.toJsonString` (the backend's `stringify`) resolves with `allowIntrinsicKeys`, as stock
  CloudFormation rendering does. A key that is a token becomes `zipmap([keys], [values])` inside the document's
  `jsonencode`; Terraform sorts and escapes the keys when it evaluates them, so the provider-canonical form holds even
  for keys unknown until apply (`bridge/evidence/round2/console-key-order.txt`). A token key outside a JSON document
  stays aws-cdk's own error, as in stock.
- **`CfnJson` is folded.** Its handler only returns `JSON.parse(Value)`; CloudFormation needs it because a template
  cannot compute a key. The bridge emits no `Custom::AWSCDKCfnJson`: `GetAtt Value` is the value itself, in place.
  The CfnUtils provider's Role and Handler, used by nothing else on this backend, are not emitted, nor the handler's
  file asset. `Ref` on a CfnJson is a synth error. The report warns per folded resource.
- **`Ref` on `AWS::Events::Rule`:** the rule name when `EventBusName` is absent (default bus), else
  `<event_bus_name>|<name>`. The pipe form follows the CloudFormation resource spec (`cfnRefIdentifier`); it is not
  checked against a live stack.
- **`aws-cdk-lib/pipelines` is refused** with a bridge error naming the pipeline: it deploys a Stage's stacks with
  CloudFormation change-set actions on the stack artifacts of the Stage's assembly, which this backend does not write.
- **`ec2.FlowLog` DestinationOptions:** the L2 writes the keys in camelCase into a JSON-typed L1 property; the bridge
  reads them as the schema's `FileFormat`, `HiveCompatiblePartitions`, `PerHourPartition` (a warning per key).

## Current results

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
  1,443 baseline-OK. 80.2% of the stock templates now equal the committed snapshots (54.4% before). History below.
- **Earlier coverage history (default flags):** **756 of 1,493** (50.6%) synthesize through the bridge and pass
  `terraform validate`. 1,443 synthesize with the stock CloudFormation backend; the other 50 need env vars, lookups or
  fixtures and stay in the denominator. One more app passes after a fix made after that sweep.
  - Caveats: `validate` is schema-only. No integ app was planned or applied, and no CFN-vs-TF comparison was made for them.
  - Top blockers among the 687 baseline-OK apps that fail (first error / anywhere): cross-stack `Export`/`Fn::ImportValue`
    234 / 298; CloudFormation types absent from awscc (27 types, led by CodeBuild Project, CloudFront Distribution,
    Cognito UserPool) 238 / 279; `UpdatePolicy` 70 / 80; nested stacks 51 / 60; Docker image assets 46 / 48.
  - Details: `coverage/results-cond/`. Earlier runs: `results/` (665 passes) and `results-r1/` (715).
  - Nested stacks flattened (branch `feat/nested-flatten`): **775 of 1,493**, against 757 for `main` on the same fork
    build and environment (18 fixed, 0 regressed; `coverage/results-nested/`).
  - awscc fork with CloudFront Distribution, Cognito UserPool, CodeBuild Project and EKS Nodegroup lifted (branch
    `feat/awscc-lift`, `coverage/run-lift.sh`, plugin dir `plugins-lift/`): **907 of 1,493** (132 fixed, 0 regressed;
    `coverage/results-lift/`). Schema-only: the lifted types are not exercised against AWS.
  - Cross-stack references (branch `feat/cross-stack`, `coverage/run-crossstack.sh`, same providers as the lift run):
    **1,174 of 1,493** (267 fixed, 0 regressed; `coverage/results-crossstack/crossstack.md`). Cross-stack is no longer
    a first error; the top ones were then UpdatePolicy (70), CloudFormation types absent from awscc (78 over 23 types)
    and Docker image assets (48). 308 import edges in 284 apps, each with its producer in the manifest's dependencies.
  - UpdatePolicy mapping (branch `feat/update-policy`, `coverage/run-updatepolicy.sh`, same providers): **1,236 of
    1,493** (62 fixed, 0 regressed; `coverage/results-updatepolicy/updatepolicy.md`). With context
    `@cdktn/bridge:dropUnsupportedPolicies` (`--drop`): 1,248. Policies left as first errors: `ResourceSignal` 7,
    `AutoScalingRollingUpdate` 3, `AutoScalingInstanceRefresh` 1, `CodeDeployLambdaAliasUpdate` 1.
  - Docker image assets (branch `feat/docker-assets`, `coverage/run-dockerassets.sh`, same providers): **1,281 of
    1,493** (45 fixed, 0 regressed; `coverage/results-dockerassets/dockerassets.md`). Of the 48 apps that failed on
    them, 45 pass and 3 show a later error. In all 48 apps with an image asset, the `dockerImages` entries equal stock's
    apart from `assumeRoleArn`.
  - Round-2 defects (branch `feat/defects-round2`, `coverage/run-round2.sh`, same providers): **1,308 of 1,493**
    (27 fixed, 0 regressed; `coverage/results-round2/round2.md`): token map keys 21, Events::Rule Ref 5, FlowLog 1. The
    pipelines apps now fail on the bridge's refusal instead of GivenStageConstruct.
  - Round 3 (branch `feat/verifier-round3`, `coverage/run-round3.sh`): default flags **1,308** (0 fixed, 0 regressed
    against round 2); integ-runner flags and context **1,332** (27 pass only with them, 3 only without: an
    env-derived 9-digit account, a lookup under the harness's strict context, an awscc schema gap). With the flags, 29
    of the 30 ReplacingUpdate groups use launch templates (all 29 used launch configurations before).
  - RFC 009 update policy (branch `feat/rfc009-update-policy`, `coverage/run-rfc009.sh`, the 89 Auto Scaling and policy
    apps only): **77** pass against 74 in round 3 (3 fixed, 0 regressed; `coverage/results-rfc009/rfc009.md`). The full
    sweep was not re-run.
  - RFC 008 signals (branch `feat/rfc008-signals`, `coverage/run-rfc008.sh`, the same 89 apps): **84**, against 77
    (7 ResourceSignal apps fixed, 0 regressed; `coverage/results-rfc008/rfc008.md`). With `--drop`: 86, unchanged. The
    full sweep was not re-run.
- **Round-2 probes:** `bridge/probes-round2.ts` (11 cases; outcomes before the fix in `evidence/round2/`), 18/18
  `terraform validate` and `tofu validate` (`evidence/round2/validate.txt`); the 58 stacks of the 27 fixed sweep apps
  pass `tofu validate` too. Upstream repros: `evidence/round2/upstream-repros/`.
- **Docker image asset probes:** `bridge/probes-dockerassets.ts` (10 cases, each compared with a stock synth:
  manifest entries and image URI / repository expressions; `evidence/probes/probes-dockerassets.txt`); all 11 stacks
  pass `terraform validate` and `tofu validate` (`evidence/dockerassets/validate.txt`); `cdk-assets@4.8.0 ls` loads and
  lists every probe manifest without credentials (`evidence/dockerassets/cdk-assets-ls.txt`). Nothing built or pushed.
- **UpdatePolicy probes:** `bridge/probes-updatepolicy.ts` (60 cases, each with its expected outcome;
  `evidence/probes/probes-updatepolicy.txt`); the 38 that synthesize pass `terraform validate` and `tofu validate`
  against the `0.4.0-dev.rfc009` build (76 runs, `evidence/updatepolicy/validate.txt`). `e2e-replace-trigger.sh` applies the ReplacingUpdate shape on `terraform_data`
  stand-ins with both tools: re-plan empty, a launch-template data change replaces the group and its dependents
  create-before-destroy, the old group destroyed last (`evidence/updatepolicy/e2e-replace-trigger.txt`). No AWS.
- **Round-3 probes** (the independent verifier's findings): `bridge/probes-round3.ts`, 24 cases that state what must
  hold and print PASS/FAIL. All pass (`evidence/probes/probes-round3.txt`); the bridge before the repair fails 22 of
  them (`evidence/round3/probes-round3.before.txt`; the 2 others are controls). Every stack of every case passes
  `terraform validate` and `tofu validate` (42 runs, `evidence/round3/validate.txt`). The qualifier cases compare the
  asset manifests (`files` and `dockerImages`) and the bucket, repository and key text with a stock synth.
- **Cross-stack probes:** `bridge/probes-crossstack.ts` (32 cases, 13 of them from the verifier round; `evidence/probes/probes-crossstack.txt`);
  every stack of every case, Stage assemblies included, passes `terraform validate` and `tofu validate` on its own
  (136 runs, `evidence/crossstack/validate.txt`). The verifier-round sweep is unchanged at 1,174 (0 regressed).
  `e2e-remote-state.sh` applies the bridge's output and remote-state JSON on `terraform_data` stand-ins with the
  local backend, terraform and tofu: the consumer reads the producer's value through the emitted path, and a changed
  producer value shows in the consumer's next plan (`evidence/crossstack/e2e-remote-state.txt`). No AWS.

## Known limits

- Not supported: cross-account references, `Fn::ImportValue` of an export made outside the app (unless valued by
  context `@cdktn/bridge:importValues`), cross-stack reads from a producer whose backend is neither `local` nor `s3`,
  signal-dependent RollingUpdate fields, `MinActiveInstancesPercent`, `CodeDeployLambdaAliasUpdate`/`StartFleet`, signal
  shapes the user-data rewrite refuses (Signals; context `@cdktn/bridge:dropUnsupportedPolicies` drops them), user data
  over 16 KB after inlining cfn-init metadata (always an error), executable file assets, template transforms, deploy-time resource/output `Condition`s (synth error; pin the parameter with context
  `@cdktn/bridge:parameterValues`), a deploy-time `Fn::If` inside a JSON document, `aws-cdk-lib/pipelines`, `Ref` on a
  `CfnJson`, and `AWS::SSM::Parameter::Value<List<...>>` parameters (cfncompat 0.4.0-dev has no list `value_type`).
- awscc's `AWS::Logs::LogGroup` schema (1.109.0 and 1.111.0) lacks `LogGroupClass` `DELIVERY`, which CloudFormation documents: such a
  log group fails `validate` (an awscc schema refresh, not a bridge fix).
- ReplacingUpdate is shown on `terraform_data` stand-ins only (`bridge/evidence/updatepolicy/e2e-replace-trigger.txt`
  and `bridge/evidence/round3/e2e-replace-identity.txt`), never against AWS: not shown are the awscc group's real
  replacement, a stale `latest_version_number` in the new group's plan, and the ordering against every transitive
  dependent. Not handled: `MixedInstancesPolicy` (a recorded loss), dependents in another stack (no
  `create_before_destroy`; CloudFormation refuses that update while the export is in use), and createOnly references
  one level further (a resource replaced because a dependent was). The trigger's misses are listed under
  "ReplacingUpdate trigger".
- `cfncompat_autoscaling_update_policy` is schema-validated only (terraform and tofu `validate` against a local build of
  an unreleased cfncompat); no plan or apply. Only resources of the same stack wait for the roll: a nested stack's or
  another stack's resource that reads the group does not. The emulator tier cannot run it (`emulator/README.md`).
- `DeletionPolicy: Retain` is recorded as a loss, not enforced. SSM parameters resolve at every plan, not at deploy.
- Assets: no stack artifact the aws-cdk CLI can select exists yet. Publish with standalone `cdk-assets` before apply
  (Terraform has no dependency edge on the object or image); the default destinations are the CDK bootstrap bucket and
  ECR repository. Image builds and pushes, and a service pulling the image, are not shown against AWS.
- Custom resources: nothing waits for IAM propagation before the first invoke. Lambda log groups can outlive a destroy.
  Responses go to a bridge-owned, unnamed `awscc_s3_bucket` per stack with a 1-day expiration rule; the synthesizer
  option `customResourceResponseBucket: '<name>'` uses an existing bucket instead (no bucket resource, no rule).
- Policy documents are canonicalized (sorted lists, `jsonencode`), not byte-equal to the template. Re-plan stability
  after apply is not shown here.
- Workarounds that belong upstream: core `CustomResourceProvider` writes a raw `{"Fn::Sub"}` object (lowered narrowly);
  cdktn re-runs aws-cdk validations in hosted mode (masked); awscc's unique-list validator rejects distinct unknown
  values (`evidence/awscc-dup-list-repro/`).

## Machine-specific, needs editing

- All scripts call tools through `mise x node@22`, `terraform@1.17.0` and `opentofu@1.13.2`. Without mise, replace those prefixes.
- `coverage/run-*.sh` prepend `~/.local/corepack-bin` to `PATH` (yarn/pnpm for lambda-nodejs bundling); adjust or drop.
- The coverage harness needs `NODE_PATH=<fork>/node_modules` when the bridge lives outside the fork's parent tree:
  aws-cdk-lib's bundled-asset packages (`@aws-cdk/asset-node-proxy-agent-v6`, `asset-awscli-v1`) resolve only from
  the fork's root `node_modules`. Without it, 37+ apps (most of the EKS ones) fail with the stock backend too.
- `coverage/run-pilot.sh` regenerates `coverage/lists/` from `$COV_FORK`. A fork at another aws-cdk version changes the lists.

## License

Apache-2.0 (see `LICENSE`), the same license as aws-cdk and cdk-terrain.
