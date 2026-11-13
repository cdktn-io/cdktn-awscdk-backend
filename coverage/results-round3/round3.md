### Round-3 sweeps (branch feat/verifier-round3)

Same fork build (aws-cdk v2.275.0 with the seam), awscc fork providers (`plugins-lift/`) and bindings as round 2.
`run-round3.sh legacy|integ` ran the full list once per context mode; `analyze-round3.js` wrote `compare-modes.json`,
`compare-runs.js` wrote `compare-legacy-to-integ.json` and each mode's `compare-round2.json`.

- **legacy** (`--context legacy`): the harness as before, default feature flags, no integ env.
- **integ** (`--context integ`, now the default): the context and environment aws-cdk's integ runner (2.205.6, as
  installed in the fork) synthesizes snapshots with, for the stock and the bridge synth alike (`integ-context.js`):
  the repository root's `integ.context.json` (83 flags, found by the runner's walk up from the test file), `set-context`
  pragmas (9 apps), the lookup dummy context when the snapshot's `integ.json` enables lookups, `CDK_INTEG_*` env,
  `aws:cdk:disable-creation-stack-traces`, and the runner's toolkit settings (version reporting off, path and asset
  metadata unset, `@aws-cdk/core:failSynthOnValidationErrors: false`). Docker bundling stays off in both modes.

| Measure | legacy | integ |
|---|---|---|
| stock CloudFormation synth OK (baseline) | 1,443 | **1,486** |
| whole app passes (synth + terraform validate) | 1,308 | **1,332** of 1,493 (89.2%; 89.6% of baseline) |
| synth-fail / validate-fail / baseline-failure | 128 / 7 / 50 | 145 / 9 / 7 |
| against round 2 (1,308) | 0 fixed, 0 regressed | |
| stock templates equal to the committed snapshot (asset hashes masked) | 1,591 of 2,925 (54.4%); 430 of 1,443 apps | **2,430 of 3,031 (80.2%); 950 of 1,486 apps** |
| ReplacingUpdate groups (stacks with a trigger) | 29, all launch configurations | 30: 29 launch templates, 1 launch configuration |

**Pass in integ only (27):** 16 needed `CDK_INTEG_*` env (stock failed too in legacy: domain names, certificates,
hosted zones), 3 cross-region/cross-account SNS and pipeline apps and 3 Service Catalog products whose stock synth
needed the flags, and singletons (`import-default-vpc`, `permissions-boundary`, `bucket-import-server-access-logs`,
`pipeline-with-pipeline-triggers`, `cross-account-pipeline-sfn-action`). Their 59 stacks pass `tofu validate`
1.13.2 too (`integ/tofu-validate-integ-only.txt`).

**Pass in legacy only (3), none a bridge regression:**
- `aws-ec2/integ.nat-instances.lit`: with `CDK_INTEG_ACCOUNT` the stack has a concrete account, and an AZ lookup for it
  is missing from the context (the snapshot does not enable lookups). The runner and stock ignore missing context; the
  harness runs the bridge with `CDKTN_BRIDGE_STRICT_CONTEXT=1`, which throws.
- `aws-events/integ.cross-account-rule`: the app builds a 9-digit account id from the integ env; awscc's schema
  requires 12 digits (`principal`).
- `aws-signer/integ.signing-profile`: flag `signingProfileNamePassedToCfn` passes `ProfileName`, which the awscc
  1.109 schema has no settable attribute for (an awscc schema gap).

**First-error ranking with integ flags** (154 baseline-OK apps that do not pass): CloudFormation types absent from
awscc 84 (79 in legacy; the 5 more are apps whose stock synth now works), pipelines refused 12, `CreationPolicy.ResourceSignal` 7,
missing context under the harness's strict mode 11 (the integ account `12345678` with lookups the snapshot does not
enable), awscc duplicate list value 5, `UpdatePolicy.AutoScalingRollingUpdate` 3, deploy-time resource Condition 3,
nested stacks 3, then singletons. No first error is new to the bridge beyond the three above.

Schema-only: nothing was planned or applied.
