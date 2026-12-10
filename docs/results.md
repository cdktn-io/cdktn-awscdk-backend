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

## 2026-12-08: cdktn-io/awscc 1.112.0 and cfncompat 0.4.0

The bindings and bridge data come from the cdktn-awscc 1.112.0 bump (PR #13: 1,794 resources, 1,703 of them with a CFN
type). Every stack pins the released cfncompat 0.4.0 instead of the `0.4.0-dev*` builds; its schema equals the
`0.4.0-dev.rfc008` build's. Same fork build (aws-cdk v2.275.0 with the seam), terraform 1.17.0, OpenTofu 1.13.2. No AWS.

- **Showcase:** all 8 variants synthesize, and all 16 validate runs pass on both tools, as recorded. The read-only plans
  were not re-run.
- **Probes:** every probe set gives its recorded outcome. Since the cfncompat pin moved, the signal and update-policy
  records have no `cfncompatPin` field; nothing else in them changed. The `validate-*.sh` runs (nested 46, cross-stack
  132, update policy 80, signals 66, Docker assets 22, round 2 18, round 3 48) all pass. They give the same lines on
  1.112.0 with the dev builds as with 0.4.0. Console evaluation: 33/33 Conditions/Mappings, 22/22 escaping,
  6/6 nested, on both tools. `e2e-remote-state.sh`, `e2e-replace-trigger.sh` and `e2e-replace-identity.sh` pass.
- **Emulator tier (T1):** 22/22 guard unit tests pass. `run.js --tool both all` gives 50/84: the 5 named tests on both
  tools plus 20 of the 37 corpus apps on both. The other 17 fail as known gaps, 0 of them new, the same as recorded
  in `emulator/README.md`.
- **Coverage, full sweep** (`coverage/results-awscc112/<mode>/`, compared with round 3's per-app results):
  - integ-runner flags and context: **1,362 of 1,493** (91.2%; 1,486 baseline-OK). That is 30 fixed and 0 regressed
    against 1,332. Outcomes: synth-fail 120, validate-fail 4, baseline failure 7.
  - default flags (`--context legacy`): **1,336** (1,443 baseline-OK). That is 28 fixed and 0 regressed against 1,308.
  - Why the 30 were fixed (integ):
    - 18 come from awscc 1.112.0:
      - `AWS::BedrockAgentCore::GatewayTarget` is now in awscc: 9 `aws-bedrockagentcore` gateway apps.
      - `AWS::Logs::Transformer`: `integ.transformer` and `integ.loggroup-transformer`.
      - `AWS::SES::ReceiptRule`: `aws-ses/integ.receipt` and `aws-ses-actions/integ.actions`.
      - "Duplicate List Value" on distinct unknown values, fixed by a patch that `cdktn-io/awscc` 1.112.0 carries:
        `asg-w-elbv2`, `alb.two-target-groups`, `alb.weighte-random-algorithm` and two CodeDeploy deployment groups.
        `asg-w-elbv2`, the only one of the 5 in the RFC 008 run of 2026-12-06 (1.111.0), still failed there.
    - 2 come from awscc 1.111.0: `AWS::EC2::ClientVpnEndpoint`, in the two `client-vpn-endpoint` apps (integ flags
      only).
    - 10 come from bridge work already counted in the 89-app runs: RFC 008 `ResourceSignal` 7, RFC 009 update policy 3.
  - With default flags, the same causes apply except the two ClientVpnEndpoint apps: 18 + 10 = 28.
  - Two apps changed only their first error: `cloudformation-include/integ.autoscaling-update-policy` (now
    `MinSuccessfulInstancesPercent`) and `aws-ssm/integ.import-parameter` (a token number).
  - `AWS::Cognito::UserPool` moved no app: 51 passing apps contain it, 44 in round 3, all of them apps that pass
    for the reasons above.
  - Top first errors with integ flags: CloudFormation types absent from awscc 69 (14 types; `AWS::AppSync::GraphQLSchema`
    30, `AWS::DocDB::DBCluster` 9, `AWS::Elasticsearch::Domain` 6, `AWS::FSx::FileSystem` 6), pipelines refused 12.
  - cfncompat 0.4.0 against the dev builds: the 89 Auto Scaling and policy apps (`lists/updatepolicy-rfc009.txt`,
    integ flags) give 86 passes with 0.4.0 pinned in all 308 stacks. Each app's outcome is the same as in the full sweep.
    The full sweep itself ran with the dev builds.

## 2026-12-08/09: the seam rebased onto aws-cdk v2.278.0

The 18 seam commits rebased from v2.275.0 onto v2.278.0 (branch `seam/synthesis-backend-v2.278.0`, not published).
One conflict: import lines in `core/lib/app.ts`, where v2.278.0 also imports `clearKnownDockerImages` and `STACK_TYPE`.
The seam diff against v2.278.0 is the same size as before: 24 files, +1,638 −55. The cloud-assembly schema stays at
major 55 (55.0.0 to 55.6.0). The bridge needed no change. Same awscc 1.112.0 bindings and bridge data, cfncompat 0.4.0,
terraform 1.17.0, OpenTofu 1.13.2. No AWS.

- **Seam fork:** the seam's 9 test suites (124 tests) and the core unit tests pass. The byte-identical gate was recorded
  from pristine v2.278.0 and checked against the rebased build. Its 110 apps (core, IAM, KMS, CloudWatch, Events, SQS,
  SNS, SSM; 6 more than on v2.275.0) pass, as before with only stack-trace line drift in two `metadata.json` files. A
  wider run over the top-level integ apps of all 90 modules (1,202 apps, 17 of them fail offline on pristine too and
  fail the same way on the fork) gives:
  - 820 apps byte-identical;
  - 362 apps that differ only in stack-trace frame lines (`stack.js` line numbers);
  - 3 apps whose asset contents also differ between two runs of the same build (`aws-lambda-nodejs/integ.function`,
    `aws-s3-deployment/integ.bucket-deployment-large-file`, `integ.bucket-deployment-cross-stack-ssm-source`).
- **Showcase:** all 8 variants synthesize; 16/16 validate runs pass. The Terraform output is byte-equal to the v2.275.0
  build's, except for E and F: their custom-resource handler asset hashes changed upstream, and they match the stock
  v2.278.0 template's.
- **Probes:** every probe set gives its recorded outcome. All `validate-*.sh` runs pass (nested 46, cross-stack 132,
  update policy 80, signals 66, Docker assets 22, round 2 18, round 3 48). Console evaluation, both tools: 33/33
  Conditions/Mappings, 22/22 escaping, 6/6 nested, equal to the evidence files. App G's condition table is unchanged.
  `e2e-remote-state.sh`, `e2e-replace-trigger.sh` and `e2e-replace-identity.sh` pass. The trigger run lists
  `hook` and `capacity_provider`, which both depend only on the new group, in the other order.
- **Emulator tier (T1):** 22/22 guard unit tests pass. `run.js --tool both all` gives 50/84, as recorded, with 0 new
  failures.
- **Coverage, full sweep** (`coverage/run-aws278.sh`, `coverage/results-aws278/<mode>/`): v2.278.0 has 1,517 integ
  apps, the 1,493 of v2.275.0 plus 24 new ones; none was removed.
  - integ-runner flags and context: **1,383 of 1,517** (91.2%; 1,510 baseline-OK). Outcomes: synth-fail 123,
    validate-fail 4, baseline failure 7.
  - default flags (`--context legacy`): **1,357** (1,467 baseline-OK).
  - On the 1,493 apps of v2.275.0 every outcome is unchanged in both modes: 1,362 and 1,336 pass, 0 fixed, 0 regressed.
    The first errors that changed name another fork path or token number. One is a stock change: the stock synth of 4
    `aws-servicecatalog` product apps under default flags now fails with `ProductStackBucketNameError` instead of a
    `TypeError`.
  - Of the 24 new apps, 21 pass in both modes, `core/integ.metadata-context` among them: the bridge drops its
    `Metadata.com.aws.cloudformation.Context` and records the drop as a loss. 3 fail:
    - `aws-lambda/integ.runtime-config`: `AWS::Lambda::Runtime` is absent from the bridge data;
    - `aws-lambda/integ.function.accelerator`: `AWS::Lambda::Function` has no `AcceleratorConfig`;
    - `aws-bedrockagentcore/integ.runtime-build-hooks`: `AWS::BedrockAgentCore::Runtime` has no `HooksConfiguration`.
  - With integ flags, CloudFormation types absent from the bridge data are the first error of 70 apps over 15 types:
    the 14 before and `AWS::Lambda::Runtime`.
  - *Correction (2026-12-09):* this section first said all 3 fail on awscc 1.112.0 provider gaps. Two of them did not:
    awscc 1.112.0 has `awscc_lambda_runtime` (with `_version` and `_alias`) and `hooks_configuration` on
    `awscc_bedrockagentcore_runtime`. The bindings and bridge data were generated from `@aws-cdk/aws-service-spec`
    0.1.222, older than v2.278.0's 0.1.234, so they lacked those CloudFormation types and properties. The provider
    gaps are the `AWS::Lambda::Function` properties `AcceleratorConfig` and `RuntimeConfig`. See the 2026-12-09
    section.

## 2026-12-09: the CDK CLI path

The backend now writes a `cdk:deployable` artifact per top-level stack, and `engine/` deploys it from a CDK CLI fork
with deployment engines ([cli.md](cli.md)). Measured on the seam build on v2.275.0, with the providers and tools
above. No AWS: every deployment ran against the local emulator (`aws-emulator-cdktn:1.0.1029-cdktn.2`).

- **Showcase:** all 8 variants synthesize. Every `cdk.tf.json` and `terraform/manifest.json` is byte-identical to
  the output before the change; `manifest.json` differs only by the added deployable (apps E and F also list their
  asset manifest as a dependency). 16/16 validate runs pass on both tools.
- **Probes:** every probe set gives its recorded outcome; `validate-crossstack.sh` passes 132/132. Cross-stack, Stage
  and same-stack-name probe assemblies list with their dependencies in the CLI fork (`cdk ls --show-dependencies`).
- **Emulator guard unit tests:** 22/22.
- **Missing context:** a pass with an unfilled AZ lookup writes `missing` and no deployable and no `terraform/`
  directory. Through the CLI, `cdk ls` performs the lookup (against the emulator's EC2 API), runs the app again and
  lists the stack.
- **Engine unit tests:** 25/25 (`node --test engine/test/*.test.js`), on plan JSON recorded from terraform 1.17.0.
- **End to end** (`engine/e2e/run.sh`, Vpc showcase, 40 resources), every step with its expected exit code on terraform
  1.17.0 and on OpenTofu 1.13.2:
  - `cdk ls`, `ls --long`, `synth`: exit 0.
  - `deploy --require-approval any-change` without a terminal: exit 1 (no terminal for the approval).
  - At a terminal: the plan is shown, the approval asked and answered, 40 resources applied, outputs printed and
    written to `--outputs-file` (deploy about 1 minute).
  - A second deploy reports no changes; a direct `plan -detailed-exitcode` in the workspace exits 0.
  - `cdk destroy` (confirmed) destroys 40; the state is empty.
  - Ctrl-C after the VPC is created: exit 1 as a partial apply, no lock file, no tool process left, the state holds the
    resources that completed and a `plan -lock-timeout=0s` works (exit 2). The next deploy creates the rest; destroy
    removes everything in state.
  - Not shown clean: the resources being created at the Ctrl-C (an internet gateway; with OpenTofu also an Elastic
    IP) stayed in the emulator outside state, because the provider cancels in-flight requests on the graceful stop. *(Correction, 2026-12-09: these leftovers came from our patch of the emulator, not the emulator or the tool; see [emulator 1.0.1163](#2026-12-09-emulator-101163).)*
  - No state file inside `cdk.out`.
- **Not re-run:** the coverage sweep, the emulator tier's `run.js`, and the read-only plans. Their inputs
  (`cdk.tf.json`, `terraform/manifest.json`) are unchanged.

## 2026-12-09: the CDK CLI path on the seam rebased onto aws-cdk v2.278.0

The five CLI-path commits cherry-picked onto the v2.278.0 branch (one conflict, in this file). Seam build on
v2.278.0, the CLI fork with two fixes (a refused approval discards the saved plan; a failed engine deploy is reported
once, plus the trace a developer build prints for every error). Same providers and tools. No AWS: every deployment ran
against the local emulator (`aws-emulator-cdktn:1.0.1029-cdktn.2`), each on a fresh one.

- **Offline:** engine unit tests 25/25, emulator guard unit tests 22/22, `run-probes.sh` equal to the evidence for
  all 13 probe sets, `run-all.sh` (apps A agnostic and concrete, B, C) synthesizes all 4 with both backends and passes
  8/8 validate runs, `validate-crossstack.sh` 132/132. The synthesized manifest lists the `cdk:deployable`.
- **Terraform 1.17.0** (`engine/e2e/run.sh`, Vpc showcase, 40 resources): every step with its expected exit code. `ls`,
  `ls --long`, `synth` 0; deploy without a terminal 1; approved deploy at a terminal 0 (63 s); no-op deploy 0; direct
  re-plan 0; destroy 0 with an empty state and the EC2 inventory back to its starting point. Ctrl-C after the VPC was
  created: exit 1, no lock file, no tool process, the VPC, internet gateway and name seed in state, `plan
  -lock-timeout=0s` 2; the next deploy 0, destroy 0. One Elastic IP, in flight at the Ctrl-C, stayed in the emulator
  outside state (on v2.275.0 it was the internet gateway: it depends on what is in flight, not on the tool). The
  interrupted deploy now prints its `EnginePartialApply` report once. *(Correction, 2026-12-09: these leftovers came from our patch of the emulator, not the emulator or the tool; see [emulator 1.0.1163](#2026-12-09-emulator-101163).)*
- **OpenTofu 1.13.2** (by hand, following [cli.md](cli.md#against-the-local-emulator)): `ls` 0; deploy without a
  terminal 1, with no `cdk-deploy.tfplan` left in the workspace; deploy at a terminal under the default `broadening`
  0, with no prompt and no plan text; destroy at a terminal 0 (40 destroyed, empty state, EC2 inventory equal to the
  start).
- **Two stacks** (`emulator/apps/crossstack.ts`, S3 state in the emulator): `ls` lists Producer and Consumer;
  `deploy --all` at a terminal deploys Producer then Consumer (0); `destroy --all --force` removes Consumer then
  Producer (0); the queue, topic and parameter are gone. Under the default `broadening` both stacks asked for
  approval, because policy-named attributes that awscc computes are unknown in the plan.

## 2026-12-09: the CDK CLI path on AWS

The same builds as the section above, against AWS in us-east-1 with providers from the public registries
(cdktn-io/awscc 1.112.0, cfncompat 0.4.0). Local state except where noted. The account inventory after the runs equals
the inventory before them; every run cleaned up through `cdk destroy`.

- **Terraform 1.17.0, Vpc showcase** (40 resources, one NAT gateway): `ls`, `ls --long` 0; deploy without a terminal 1
  with no saved plan left; approved deploy at a terminal 0 (232 s, the NAT gateway alone 139 s); no-op deploy 0;
  direct re-plan 0; destroy at a terminal 0 (136 s). The outputs match the VPC and subnets described in AWS.
- **Ctrl-C, Terraform, two interrupt points:** right after the VPC was created, and while the NAT gateway was being
  created. Both: exit 1 with one `EnginePartialApply` report, no lock file, no tool process left. Nothing existed in
  AWS that was missing from state, at the interrupt and three minutes later. The resources in flight (Elastic IP and
  internet gateway; NAT gateway, a route table and its association) were in state as tainted with their real ids.
  Their Cloud Control requests ran on to SUCCESS; the provider made no cancel call. The next deploy replaced the
  tainted resources (0, no "already exists"), and `destroy --force` left nothing. So the leftovers seen on the
  emulator did not occur here. Not tried: a Ctrl-C in the first seconds of a create, and a second Ctrl-C. *(Correction, 2026-12-09: these leftovers came from our patch of the emulator, not the emulator or the tool; see [emulator 1.0.1163](#2026-12-09-emulator-101163).)*
- **OpenTofu 1.13.2, Vpc showcase:** `ls` 0; deploy under the default `broadening` 0 (263 s, no prompt); direct
  re-plan 0; `destroy --force` 0 (121 s).
- **Two stacks, S3 state:** a copy of `emulator/apps/crossstack.ts` with the bucket and names taken from the
  environment, since that app hard-codes the emulator's bucket and endpoints. `ls --show-dependencies` 0;
  `deploy --all` at a terminal 0 (183 s), both stacks asking for approval under `broadening`; the queue, the topic
  and the parameter holding the queue ARN exist in AWS; `destroy --all --force` 0 (240 s), Consumer then Producer.
- **Workspace key:** the Vpc showcase declares the placeholder account `000000000000`, so its workspace is keyed
  under that account although the deployment used real credentials. The environment-agnostic two-stack app resolved
  to the real account.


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
  which shows a failed publish stopping the stack. No image push has completed on this path.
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

## 2026-12-10: stack tags through aws-cdk's tag managers

Stack tags are now set on each L1's own aws-cdk tag manager before the bridge resolves the L1, instead of being merged
by the bridge into a property named `Tags`. For a raw `CfnResource` the bridge builds a tag manager over the tag
property its awscc binding names ([known-limits.md](known-limits.md#stack-tags)). Inputs as in the 1.112.1 section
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
