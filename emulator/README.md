# T1: emulator apply tier

Apply bridge output against a local [AWS Emulator](https://github.com/aws/aws-emulator) with the real providers
(cdktn-io/awscc 1.112.1, cfncompat 0.4.0), on `terraform` 1.17.0 and OpenTofu 1.13.2. It needs no AWS account and no
credentials: every call goes to `https://127.0.0.1:<port>` with the emulator's dummy credentials.

The type list and the measurements behind it date from a per-type probe of the pinned image (2026-12-03).

## Run

```sh
emulator/setup.sh                     # once: providers into emulator/.scratch/plugins, cdk-assets
export NODE_PATH=<aws-cdk fork>/node_modules COV_FORK=<aws-cdk fork>   # corpus apps only
node emulator/run.js --tool both --jobs 4 all        # or: named | corpus | <test name> | <corpus id>
node --test emulator/test/*.test.js                  # guard unit tests (no emulator)
node emulator/report.js [regex]                      # table of the latest results, first error per test
node emulator/corpus/select.js <all-round3-integ.json>   # re-select corpus apps (writes corpus/selection.json)
```

Per test and tool, `run.js` uses a **fresh emulator** (`emu.sh start <port>`, about 1 s; state is in memory, and a
failed apply poisons a later destroy, so state is never reused), then:

1. fixtures through the service APIs: `tfstate` (versioned), the CDK bootstrap asset bucket, `t1-cfncompat-responses`;
2. synth through the bridge (showcase app, an app in `apps/`, or a corpus app through `coverage/harness.js`) with
   `retainPolicy: 'record'` (env `BRIDGE_RETAIN_POLICY`, read by each entry point), so destroy deletes the resources
   aws-cdk retains by default; a test can set its own `retainPolicy` (`retain-forget-default` keeps the default);
3. `emulator_override.tf.json` next to each `cdk.tf.json`: an `endpoints` block per provider configuration (aliases
   kept, region untouched). No bridge change; S3 state comes from the bridge's own `backend` option;
4. `cdk-assets publish` for each asset manifest with file assets (Docker image assets fail the run: not in T1);
5. `init` (terraform: awscc from the Terraform registry, cfncompat from the plugin dir; tofu: `-plugin-dir`), `apply`
   per stack in dependency order;
6. **guard** (below), then a **visibility check**: each real resource in state must appear in its owning service's
   own listing (SQS `ListQueues`, Lambda `ListFunctions`, ...), never Cloud Control;
7. re-plan with `-detailed-exitcode` must be empty; the test's checks run against the service APIs;
8. optional in-place update (edit or re-synth), then apply, guard, visibility, empty re-plan and checks again;
9. `destroy` in reverse order (OpenTofu with `-suppress-forget-errors`, as the engine runs it), the test's
   `afterDestroy` checks, then **nothing left**: the service inventory must equal the pre-apply baseline
   (except what a test allows, e.g. `/aws/lambda/*` log groups the Lambda runtime creates, as on AWS).

Results: `emulator/.scratch/runs/<test>/<tool>/` (`result.json`, per-step logs, state JSON, guard JSON,
emulator log) and `emulator/.scratch/summary-*.json`. Telemetry is off in every container
(`EMULATOR_TELEMETRY=off` and `--telemetry off`); `emu.sh` refuses to continue unless the startup log says so.

## An emulator for the CDK CLI path

`cdk deploy` through the CLI fork and `engine/` ([docs/cli-examples.md](../docs/cli-examples.md#against-the-local-emulator)) uses an
emulator started by hand, without `run.js`:

```sh
lsof -nP -iTCP:47812 -sTCP:LISTEN || true                      # nothing printed: the port is free
EMULATOR_IMAGE=aws-emulator-cdktn:1.0.1163-cdktn.1 emulator/emu.sh start 47812
eval "$(emulator/emu.sh env 47812)"                            # endpoint, CA bundle, dummy credentials, us-east-1
emulator/emu.sh stop 47812                                     # when done (stop only the ports you started)
```

`EMULATOR_IMAGE` overrides the pin of `emulator-image.env` for `emu.sh`. The Vpc showcase (app A) needs the opt-in
`cdktn` image (`EMULATOR_IMAGE_CDKTN`): on the default pin the EC2/VPC types are empty records, so its resources
"apply" without existing in EC2. The provider endpoints go into the project's `cdk.json` as
`engines.terraform.providerOverrides`, with the services of `lib/override.js` for each provider (`awscc`:
`cloudcontrolapi`, `iam`, `sts`; `cfncompat`: `ec2`, `lambda`, `s3`, `secretsmanager`, `sns`, `ssm`, `sts`);
[docs/cli-examples.md](../docs/cli-examples.md#against-the-local-emulator) has a complete example. `engine/e2e/run.sh` starts, uses and
stops its own emulator.

## The honesty guard

The emulator implements 15 Cloud Control types for real at 1.0.1163, the same 15 as at 1.0.1029 (`real-types.json`, from
the source tag and a per-type probe of the image). Every other type is stored as an empty record and reports SUCCESS: an IAM role "applies" while
nothing exists in IAM and its `Arn` is null. After every apply, `lib/guard.js` fails the run when state holds a
resource whose type is not real, unless the test declares that resource as a fake with a reason. Non-Cloud-Control
entries are accepted only when `real-types.json` lists them (`cfncompat_custom_resource`, `terraform_data`, cfncompat
data sources, `terraform_remote_state`). `guard-rejects-blob` is the negative test: an unread IAM role applies and the
run must fail at the guard.

**A green run means:** every non-fake resource was created, read, updated and deleted in the emulator's own service
stores, showed up through its service API, re-planned empty and left nothing behind; the checks saw the effects.

**It does not mean** the app works on AWS. Declared fakes are hollow by construction (app C's roles are pre-created
with AdministratorAccess, so its policy documents are untested). The emulator's semantics are not AWS's (below).

## Tests

| Test | What |
|---|---|
| `showcase-c-sfn` | app C (Step Functions, Lambda, SQS, DynamoDB). Roles: pre-created through the IAM API and declared as fakes (`lib/fake-iam-roles.js`). Starts an execution (SUCCEEDED, the DynamoDB item and SQS message checked); update: Lambda timeout, queue visibility, table tag, read back |
| `crossstack-s3-remote-state` | `apps/crossstack.ts`: S3 state in the emulator, `terraform_remote_state`; update renames the producer's queue and the consumer's topic is replaced |
| `cfncompat-python-custom-resource` | `apps/python-cr.ts`: python3.13 handler from a file asset (cdk-assets), imported pre-created role, `customResourceResponseBucket` option; Create, Update (property change), Delete |
| `cfncompat-pseudo-and-data-sources` | `apps/pseudo.ts`: account, region, partition, URL suffix, stack name/id, `Fn::GetAZs` (vs EC2), SSM-typed parameter, `sub`/`base64`/`cidr`; no resource |
| `retain-forget-default` | `apps/retain.ts` on the bridge default `retainPolicy: 'forget'`: a DynamoDB table (retained by aws-cdk) and an SQS queue. The table has `destroy = false`; a rename forgets the old table and creates the new one; destroy deletes the queue and leaves both tables in DynamoDB with empty state; the test then deletes them |
| `guard-rejects-blob` | negative test (above) |
| `corpus:<id>` | coverage-corpus apps chosen by `corpus/select.js`: round-3 pass, every managed type real, no bucket, no custom resource (`corpus/selection.json`) |

## Results (2026-12-03, emulator 1.0.1029; same outcomes on 2026-12-06 with cdktn-io/awscc 1.111.0 and on 2026-12-09 with emulator 1.0.1163)

2026-12-17, with `retainPolicy` (above): the six named tests, `retain-forget-default` among them, pass on both tools;
the whole tier was not re-run.

The five named tests pass on terraform and tofu. Corpus: 37 apps selected (1,332 pass → 54 real-types-only → 37
without bucket or custom resource); **20 pass on both tools**, 17 fail on both with the same first error:

- 14 at a native handler that refuses a property: DynamoDB `GlobalSecondaryIndexes` (5), `ResourcePolicy` (3),
  `PointInTimeRecoverySpecification`, `OnDemandThroughput`, `ContributorInsightsSpecification`; CloudWatch Alarm
  `Metrics` (2); SecretsManager `ReplicaRegions`;
- 2 at an unnamed CloudWatch alarm ("AlarmId is not a property": the unnamed-bucket identifier bug, another type);
- 1 PromQL alarm refused by the emulator's schema ("required key [ComparisonOperator]");
- `core/integ.cross-region-references-weak` passes. Two bridge defects were fixed: the stack's concrete region now wins
  over the synthesizer option, and `lib/inventory.js` lists every provider region the stacks use. Before those fixes
  the tier was 19/37.

`known-gaps.json` lists every failing corpus app for each flavour, with its cause category, the refused property or
missing object, and an upstream issue where one exists. The runner labels each failure as a known gap or a new failure.
It exits non-zero only on new failures, and on known gaps that now pass, which must be removed from the list.

Accepted differences on the `T1_EMULATOR=cdktn` image:
- Each fallback type creates a shadow `CloudControl-*` stack, and those stacks appear in CloudFormation `ListStacks`.
- Reads of fallback types come from CloudFormation's stored declaration, so a change made through the service API is
  not seen. The tier cannot test drift detection for those types.
- The default pin stays stock, and the patched image stays opt-in through `T1_EMULATOR=cdktn`.

## Pin and rebuild

`emulator-image.env` is the one pin: `aws-emulator:1.0.1163`, the upstream signed LTS RPM packaged like
TerraConstructs/aws-emulator-docker (not a source build, not patched). Upstream publishes no image, and TerraConstructs'
`1.0.598.1` is too old (Lambda::Function is a blob there). To rebuild: `emulator/docker/build-image.sh` downloads the
RPM, checks its sha256 against the pin, and the Docker build checks the RPM signature against the AWS key
(`docker/aws-emulator-signing-key.asc`, fingerprint in the pin) before `rpm -i`. `BASE_IMAGE=<local amazonlinux 2023
image>` avoids a registry pull. On a bump: update the pin, re-derive `real-types.json` from the source
(`native.rs` `NativeResources::built()`, `owning_api/*.rs`), re-probe each Cloud Control type on the new image, then
`corpus/select.js` and the whole tier.
At a bump both RPMs (aarch64 and x86_64) are downloaded, each passes `rpmkeys --checksig` against that key, and both
digests go in the pin; only the host architecture's RPM is built into an image.

`T1_EMULATOR=cdktn` selects the opt-in patched image (`EMULATOR_IMAGE_CDKTN`), which is built from an emulator source patch (not part
of this repository) in which Cloud Control falls back to CloudFormation. Selecting it merges `real-types-cdktn.json` into the guard: those types are
checked through their own service API. It also drops the fake IAM roles and uses `corpus/selection-cdktn.json`.
Build it with `LOCAL_BINARY=<aarch64 binary> LOCAL_TAG=<tag> docker/build-image.sh`, after the stock image of the same
version (the binary is installed over it). The binary's `.sha256` must sit next to it. The patched binary is rebuilt from
source for every upstream version: its release build peaks at about 77 GiB of memory in one compiler process, so it is
built on a temporary 128 GiB build machine, not on a laptop.

## Three tiers

| Tier | What | Where |
|---|---|---|
| T0 synth + validate | the 1,332-app corpus, probe sets, `terraform`/`tofu validate` | no AWS (`coverage/`, `bridge/run-probes.sh`) |
| T1 emulator apply | this directory: apply, empty re-plan, in-place update, destroy, leftovers; S3 state and remote state; cfncompat functions and data sources; Python custom-resource transport; `cdk-assets` file publishing | local emulator |
| T2 real AWS | everything below | a small account, rare runs |

**Stays real-AWS-only (T2):**

- `cfncompat_autoscaling_update_policy` (UpdatePolicy RollingUpdate and InstanceRefresh). The bridge creates the group
  and launch template through awscc, and Cloud Control stores both as empty records on the stock and the `cdktn` image
  (neither is in `real-types*.json`), so a refresh would target a group that does not exist in the Auto Scaling service.
  The provider's own emulator test creates them through the Auto Scaling and EC2 APIs instead.
- `cfncompat_wait_condition_handle` / `cfncompat_wait_condition` (cfncompat RFC 008 signals). There is no tier test
  yet, for three reasons:
  - The bridge's `cfncompat_signals` bucket is an unnamed `awscc_s3_bucket`, which the emulator refuses. A test would
    need the `signalBucket` option with a fixture bucket.
  - EC2 is a blob type, so no instance boots and runs the rewritten user data.
  - The runner applies each stack in one pass, with nothing to send a signal while the wait polls.

  A test that fits the tier would be a WaitCondition-only app (handle, wait, `Data` output, `signalBucket` = fixture)
  with these steps:
  1. `apply -target` the handle.
  2. Read the URL with `output -raw`.
  3. PUT a cfn-signal body to it.
  4. Run the full apply: the wait must finish, and `Data` must hold the signal's data.

  The schema side is covered at T0 (`bridge/probes-signals.ts`, `validate-signals.sh`). The provider's own tests cover
  the transport.

- IAM: Role, RolePolicy, InstanceProfile are blobs, so policy documents are never exercised; IAM propagation waits
  cannot be tested (the emulator is immediately consistent); full IAM policy evaluation.
- Blob types: EC2/VPC, KMS, Events, Route 53, ECS, ECR, ELBv2, API Gateway v1, Lambda Permission and
  EventSourceMapping, SQS/S3 bucket policies, Auto Scaling (so the ReplacingUpdate trigger on a real group).
- Unnamed S3 buckets and the bucket properties the emulator refuses (lifecycle, notifications, CORS, ...); the
  bridge's default custom-resource response bucket is both.
- Node.js custom resources (the emulator's Node guest cannot reach the presigned response URL), so the CDK provider
  framework and core `CustomResourceProvider`.
- Docker image assets; `cdk-assets` with publishing roles.
- Real awscc handler behaviour: replacement vs update, read-only/write-only drift, AWS identifier formats, update
  stabilization; Cloud Control schema validation; real quotas; eventual consistency of Lambda, aliases, Route 53.
