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
