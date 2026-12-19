# Earlier results (2026-12-09: bindings to emulator 1.0.1163)

Paths starting with `evidence/` are under `bridge/`. The latest results are in [results.md](results.md).

## 2026-12-09: bindings from aws-service-spec 0.1.234

The awscc bindings and bridge data now come from cdktn-awscc `main` at
[`ed55c4a0`](https://github.com/cdktn-io/cdktn-awscc/commit/ed55c4a054393f0ef182d9c5751d12a04199f0c5) (PR #14:
`@aws-cdk/aws-service-spec` 0.1.234, the version aws-cdk-lib v2.278.0 pins; it was 0.1.222). The awscc 1.112.0 schema
is the same. The bridge data now matches 1,753 of 1,794 awscc resources to a CloudFormation type. Same fork build
(`seam/synthesis-backend-v2.278.0` at `6e86701a26`), cdktn tarball, cfncompat 0.4.0 and terraform 1.17.0. No AWS.

- **Coverage, full sweep** (`coverage/run-spec234.sh`, `coverage/results-spec234/<mode>/`, compared per app with
  `results-aws278/`), 8 workers: 21 minutes with integ flags, 15 with default flags.
  - integ-runner flags and context: **1,384 of 1,517** (91.2%; 1,510 baseline-OK), against 1,383. That is 1 fixed and
    0 regressed. Outcomes: synth-fail 122, validate-fail 4, baseline failure 7.
  - default flags (`--context legacy`): **1,358** (1,467 baseline-OK), against 1,357. Again 1 fixed and 0 regressed.
  - Fixed in both modes: `aws-bedrockagentcore/integ.runtime-build-hooks`. `HooksConfiguration` is in the
    0.1.234 spec, and awscc 1.112.0 has `hooks_configuration`.
  - Three apps changed only their first error, in both modes:
    - `aws-lambda/integ.runtime-config` now fails on its explicit `CliCredentialsStackSynthesizer`. The seam refuses a
      synthesizer that writes a CloudFormation template (`TemplateRequiresCloudFormationBackend`). Before, the
      missing `AWS::Lambda::Runtime` failed first. `AWS::Lambda::Runtime`, `RuntimeVersion` and `RuntimeAlias` are
      now in the bridge data. The app's two functions also set `RuntimeConfig`, which the binding marks as having no
      settable awscc attribute. That is the next error, read from the binding: the sweep stops at the synthesizer.
    - `aws-lambda/integ.function.accelerator` still fails on `AcceleratorConfig`. The message changed from
      "unknown property" to "a CloudFormation property that awscc has no settable attribute for". Upstream awscc
      has stopped updating the `awscc_lambda_function` schema
      ([hashicorp/terraform-provider-awscc#3229](https://github.com/hashicorp/terraform-provider-awscc/issues/3229)),
      so neither `AcceleratorConfig` nor `RuntimeConfig` is in it.
    - `aws-ssm/integ.import-parameter`: only the token number in the message changed.
  - CloudFormation types absent from the bridge data are now the first error of 69 apps over 14 types (integ flags),
    the 14 of v2.275.0. In the tables, the count of absent types with any occurrence went from 23 to 20 (integ) and
    from 22 to 19 (default flags).
  - On the 1,493 apps that v2.275.0 also has, every outcome is still the same as on v2.275.0.
- **Not re-run:** showcase, probes and the emulator tier.

## 2026-12-09: assets on the CDK CLI path

The CLI fork of the sections above plus `feat/deployable-assets` (toolkit-lib builds and publishes a deployable's
assets before its engine runs). No AWS: each run on a fresh local emulator (`aws-emulator-cdktn:1.0.1029-cdktn.2`)
through `engine/e2e/assets.sh`, app `emulator/apps/lambda-asset.ts` (a python3.13 Lambda from `Code.fromAsset`, its
role created by the stack).

- **Terraform 1.17.0 and OpenTofu 1.13.2, file asset:** every step with its expected exit code. Deploy before the
  bootstrap bucket exists 1 (`No bucket named 'cdk-hnb659fds-assets-000000000000-us-east-1'`), no engine workspace and
  no function; with the bucket, deploy 0: the asset is built, published as `<hash>.zip`, then the role and the
  function are applied (about 30 s); invoking the function returns the handler's marker, so the code that runs is the
  object the CLI uploaded; a second deploy 0 with no build or publish line and no changes; destroy 0, no function left.
- **Docker image asset (Terraform):** the CLI builds the image, logs in to the emulator's ECR endpoint (into the run's
  own `DOCKER_CONFIG`), tags and pushes; the push fails because the emulator's repository URI
  (`000000000000.dkr.ecr.us-east-1.localhost`) has no port. The deploy exits 1 before the engine runs (no function),
  which shows a failed publish stopping the stack. No image push has completed on the emulator. *(2026-12-16: it passes
  on AWS, see [Docker image asset on AWS](results-history-3.md#2026-12-16-docker-image-asset-on-aws).)*
- **CLI fork unit tests:** toolkit-lib 2,366 passed, 1 skipped (9 new); aws-cdk 1,116 passed, 12 failed, 3 skipped (1 new
  test, passing): the 11 .NET init/migrate failures of the base, and one TypeScript init test that timed out under
  load and passes alone.

## 2026-12-09: cdktn-io/awscc 1.112.1

`cdktn-io/awscc` 1.112.1 lifts the schema freeze on `awscc_lambda_function` and adds `accelerator_config`,
`runtime_config`, `durable_config.kms_key_arn` and `file_system_configs[].s3_files_config`. Its other change, to
Cognito UserPool behaviour, does not change the schema. The bindings and bridge data come from the cdktn-awscc bump
on branch `chore/awscc-1.112.1` ([PR #16](https://github.com/cdktn-io/cdktn-awscc/pull/16),
not merged yet), installed as its `pnpm package --targets js` tarball (`local-packages/cdktn-awscc.tgz`, bridge data
inside). Only `CcFunction` changed. The bridge data still matches 1,753 of 1,794 awscc resources, with the same Ref
counts, and has 8 more property entries. Top-level `KmsKeyArn` and `DurableConfig.KMSKeyArn` both map to
`kms_key_arn`, each at its own level. Same fork build (`seam/synthesis-backend-v2.278.0` at `6e86701a26`, packed by
`scripts/local-deps.sh`), cdktn tarball, cfncompat 0.4.0, terraform 1.17.0 and OpenTofu 1.13.2. Both tools installed
awscc 1.112.1 from their registry, as each `.terraform.lock.hcl` shows. No AWS.

- **Showcase:** all 8 variants synthesize. Every `cdk.tf.json` and `terraform/manifest.json` is byte-identical to a
  synth with the 1.112.0 bindings and bridge data; `manifest.json` differs only in `minimumCliVersion` (the packed
  aws-cdk-lib takes `@aws-cdk/cloud-assembly-schema` from npm). 16/16 validate runs pass on both tools.
- **Probes:** `run-probes.sh` matches the evidence for all 13 probe sets.
- **Consumer smoke test:** the backend, engine and the three dependency tarballs in a fresh project, plain
  `npm install`: app B synthesizes with tsx and with node, the same output as the showcase, and `terraform validate`
  passes on awscc 1.112.1.
- **Coverage, full sweep** (`coverage/run-awscc1121.sh`, `coverage/results-awscc1121/<mode>/`, compared per app with
  `results-spec234/`), 8 workers: 21 minutes with integ flags, 20 with default flags.
  - integ-runner flags and context: **1,386 of 1,517** (91.4%; 1,510 baseline-OK), against 1,384. That is 2 fixed and
    0 regressed. Outcomes: synth-fail 120, validate-fail 4, baseline failure 7.
  - default flags (`--context legacy`): **1,360** (1,467 baseline-OK), against 1,358. Again 2 fixed and 0 regressed.
  - Fixed in both modes:
    - `aws-lambda/integ.function.accelerator`. Its function now renders `accelerator_config` with
      `accelerator_memory_size = 24`.
    - `aws-lambda/integ.lambda.s3files-filesystem`, which failed on `FileSystemConfigs[].S3FilesConfig`.
    The first error of both had been "a CloudFormation property that awscc has no settable attribute for". `tofu
    validate` also passes on both apps' stacks.
  - `aws-lambda/integ.runtime-config` still fails, in both modes, on its explicit `CliCredentialsStackSynthesizer`
    (`TemplateRequiresCloudFormationBackend`, from the seam). `RuntimeConfig`, which the binding could not set
    before, is now in the binding. The sweep stops at the synthesizer, so no run reaches it.
  - Only the token number in the first error of `aws-ssm/integ.import-parameter` changed, in both modes.
  - The same sweep run first on the source layout (the cdktn-awscc `generated/` tree and a `pnpm bridge-data` directory,
    loaded through symlinks) gives the same outcome for every app in both modes; only token numbers in two first
    errors differ. Of the `cdk.tf.json` files both runs emit (2,748 stacks with integ flags, 2,675 with default flags),
    all are byte-identical except 321 and 316 stacks that differ only in the integ-tests assertion `salt`, a timestamp,
    and 4 per mode whose stock CloudFormation template also differs between runs (assertion hashes, asset hashes).
- **Not re-run:** the emulator tier (its plugin dir still holds awscc 1.112.0) and the read-only plans.
- **Constraint:** the bridge still emits `version = "~> 1.112"`, so a lock file pinned to awscc 1.112.0 still
  satisfies it. A configuration that sets one of the new attributes then fails `validate`. Checked with OpenTofu on
  awscc 1.112.0 and the accelerator app: `Extraneous JSON object property`, `No argument or block type is named
  "accelerator_config"`. Ruling that out needs a floor at the patch level, for example `>= 1.112.1, < 2.0.0`.

## 2026-12-09: awscc version floor

The bridge now emits `version = ">= 1.112.1, < 2.0.0"` for awscc: at least the version the awscc classes were
generated from, any 1.x release above it. Same inputs as the 1.112.1 section above. No AWS.

- **Showcase:** 8 `cdk.tf.json` differ from the previous output, each only in that version line. 16/16 validate runs
  pass on both tools, and each lock file records the new constraint with awscc 1.112.1.
- **Probes:** `run-probes.sh` matches the evidence for all 13 probe sets; no committed evidence contains the constraint.
- **Lock file at 1.112.0** (OpenTofu): the previous output initialises against it; the new output fails `init` with
  `locked provider ... 1.112.0 does not match configured version constraint >= 1.112.1, < 2.0.0`.
- **Lambda apps** (coverage harness, both modes): `integ.function.accelerator` and `integ.lambda.s3files-filesystem`
  pass; `integ.runtime-config` still fails on `TemplateRequiresCloudFormationBackend`. The full sweep was not re-run.
- **Emulator tier and CLI end-to-end, OpenTofu:** both take awscc from the local plugin directory, which held 1.112.0;
  against it the new output fails `init` (`no available releases match the given constraints >= 1.112.1, < 2.0.0`).
  `emulator/setup.sh` and the README now name the 1.112.1 release. With that binary in `plugins/`, `engine/e2e/run.sh`
  on OpenTofu has the expected exit code at all 13 steps, and the tier's 5 named tests pass on OpenTofu on the cdktn
  image (`aws-emulator-cdktn:1.0.1029-cdktn.2`). The corpus tier and the terraform side (awscc from the registry, as
  before) were not re-run.

## 2026-12-09: emulator 1.0.1163

The T1 tier moves to upstream aws-emulator 1.0.1163 (release 2026.12.09, commit `4d7027ab`), the signed LTS RPM. The
opt-in cdktn image is `aws-emulator-cdktn:1.0.1163-cdktn.1`: our Cloud Control-to-CloudFormation patch rebased onto
1.0.1163, plus a fix that reports a stack-provisioned resource's identifier while its create is still in progress.
The tier ran on the bridge as it was before the 1.112.1 bindings and the version floor of the two sections above
(bindings and bridge data from awscc 1.112.0, constraint `~> 1.112`), with cfncompat 0.4.0, on terraform 1.17.0 and OpenTofu 1.13.2. The lock files show which awscc each
tool used: terraform installed 1.112.1 from its registry, and OpenTofu used 1.112.0 from the tier's plugin directory.
The corpus apps were synthesized with the v2.278.0 fork. No AWS.

- **Types:** the stock image implements the same 15 Cloud Control types as 1.0.1029. The type registry in the source
  is unchanged, and a per-type probe of the image matches the 1.0.1029 probe on every row. On the cdktn image all 15
  types of `real-types-cdktn.json` are created, seen through their own service API and deleted.
- **Stock tier** (`node emulator/run.js --tool both all`): 50/84, the same as on 1.0.1029. The 5 named tests pass,
  and 20/37 corpus apps pass on each tool. Every failure is a known gap with the same first error; no gap passes.
- **cdktn tier** (`T1_EMULATOR=cdktn`): 204/292, the same as on `1.0.1029-cdktn.2`. That is 5/5 named tests and
  97/141 corpus apps on each tool. The failing apps are the same 44, all known gaps. Six `aws-lambda-nodejs` apps fail
  for the same harness reason as before: their asset is the whole fork checkout. Their first error changed, though.
  The v2.278.0 checkout is smaller (3.8 GB), so the zip now finishes within `cdk-assets`' 900 s and its upload fails.
  The emulator refuses a GB-sized `UploadPart` with `ServiceUnavailable`, and `1.0.1029-cdktn.2` refuses a 1.5 GB
  upload the same way. `known-gaps.json` now matches either outcome.
- **Stricter IAM trust policies in 1.0.1163** (non-STS actions or a `Resource` in a trust statement are refused):
  no run hit them.
- **Interrupts** (`engine/e2e/run.sh`, Vpc showcase): every step has its expected exit code on terraform and OpenTofu.
  The Ctrl-C leftovers of the sections above came from our patch. On AWS nothing was left, and the stock emulator has
  no EC2 types to leave behind.
  - Up to `1.0.1029-cdktn.2`, a type the patch provisions through a CloudFormation stack (Elastic IP, internet
    gateway, VPC, ...) reported no identifier until SUCCESS. awscc saves the identifier of the last status it polled,
    so an interrupted create left the resource outside state.
  - `1.0.1163-cdktn.1` names the resource as soon as it exists. Polled every 1.5 s, a VPC is named by the first poll
    after it appears; an Elastic IP and an internet gateway are named while still `IN_PROGRESS`, where before they
    were null until SUCCESS.
  - Resources can still be left behind. The shadow stack creates the resource 3 to 5 s after the request. awscc
    polls at once, then after at least 5 s with growing jittered delays. A Ctrl-C after the resource exists but before
    the next poll still leaves it outside state.
  - Four runs: with Ctrl-C at the VPC's completion (terraform), nothing was in flight and nothing was left. With Ctrl-C
    at the EIP's `Creating...`, nothing existed yet and nothing was left. With Ctrl-C 10 s into the internet gateway,
    a VPC and an Elastic IP were left. OpenTofu with Ctrl-C at the VPC's completion left an internet gateway.
  - On AWS the same race is limited to the first seconds of a create ([cli.md](cli.md)).
- **Emulator crate tests on Linux** (aarch64, the rebased patch): Cloud Control 48 unit and 217 integration tests,
  CloudFormation 637 unit and 2,043 integration tests, none failing. The CloudFormation custom-resource tests that fail
  on macOS (Lambda-backed providers) pass on Linux, so their macOS failures come from the macOS Lambda runtime.
