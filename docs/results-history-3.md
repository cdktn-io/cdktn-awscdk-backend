# Earlier results (2026-12-10 to 2026-12-16: tag managers to the exact awscc pin)

Paths starting with `evidence/` are under `bridge/`. The latest results are in [results.md](results.md).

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
