# Known limits

- Not supported: cross-account references, `Fn::ImportValue` of an export made outside the app (unless valued by
  context `@cdktn/bridge:importValues`), cross-stack reads from a producer whose backend is neither `local` nor `s3`,
  signal-dependent RollingUpdate fields, `MinActiveInstancesPercent`, `CodeDeployLambdaAliasUpdate`/`StartFleet`, signal
  shapes the user-data rewrite refuses ([signals.md](signals.md); context `@cdktn/bridge:dropUnsupportedPolicies` drops them), user data
  over 16 KB after inlining cfn-init metadata (always an error), executable file assets, template transforms, deploy-time resource/output `Condition`s (synth error; pin the parameter with context
  `@cdktn/bridge:parameterValues`), a deploy-time `Fn::If` inside a JSON document, `aws-cdk-lib/pipelines` stage deployments (`addStage`) and
  self-mutation (use `TerraformDeployStep`, [pipelines.md](pipelines.md)), `Ref` on a
  `CfnJson`, and `AWS::SSM::Parameter::Value<List<...>>` parameters (cfncompat 0.4.0 has no list `value_type`).
- awscc's `AWS::Logs::LogGroup` schema (1.109.0 to 1.112.0) lacks `LogGroupClass` `DELIVERY`, which CloudFormation documents: such a
  log group fails `validate` (an awscc schema refresh, not a bridge fix).
- ReplacingUpdate is shown on `terraform_data` stand-ins only (`bridge/evidence/updatepolicy/e2e-replace-trigger.txt`
  and `bridge/evidence/round3/e2e-replace-identity.txt`), never against AWS: not shown are the awscc group's real
  replacement, a stale `latest_version_number` in the new group's plan, and the ordering against every transitive
  dependent. Not handled: `MixedInstancesPolicy` (a recorded loss), dependents in another stack (no
  `create_before_destroy`; CloudFormation refuses that update while the export is in use), and createOnly references
  one level further (a resource replaced because a dependent was). The trigger's misses are listed under
  "ReplacingUpdate trigger" in [update-policy.md](update-policy.md).
- `cfncompat_autoscaling_update_policy` is schema-validated only (terraform and tofu `validate`, cfncompat 0.4.0 and
  earlier pre-release builds); no plan or apply. Only resources of the same stack wait for the roll: a nested stack's or
  another stack's resource that reads the group does not. The emulator tier cannot run it (`emulator/README.md`).
- `DeletionPolicy: Retain` becomes `lifecycle { destroy = false }` (`retainPolicy`, [removal-policy.md](removal-policy.md)):
  destroy and replacement forget the object, but on Terraform a resource removed from the app is deleted (OpenTofu
  forgets it). Under `forget` a stack needs `targetVersions` terraform >= 1.16.3 and OpenTofu >= 1.12.4 (the bridge's
  default when none are declared). `Snapshot` keeps the resource and
  takes no snapshot; `UpdateReplacePolicy: Retain` alone is dropped. SSM parameters resolve at every plan, not at deploy.
- Assets: `cdk deploy` through the CLI fork publishes them before the engine applies the stack
  ([cli.md](cli.md#assets)); shown on the local emulator for a file asset (Terraform and OpenTofu). Applying the
  Terraform output by hand still needs standalone `cdk-assets` first (Terraform has no dependency edge on the object
  or image). Either way the destinations are the CDK bootstrap bucket and ECR repository, which must exist, and the
  caller's credentials publish (no publishing roles). An image push and a Lambda function running the image pass on AWS with both tools
  ([results.md](results.md#2026-12-16-docker-image-asset-on-aws)), not on the emulator; no other service pulling an image was tried. `cdk gc` would delete these assets (it sees only CloudFormation templates).
- Custom resources: nothing waits for IAM propagation before the first invoke. Lambda log groups can outlive a destroy.
  Responses go to a bridge-owned, unnamed `awscc_s3_bucket` per stack with a 1-day expiration rule; the synthesizer
  option `customResourceResponseBucket: '<name>'` uses an existing bucket instead (no bucket resource, no rule).
- Policy documents are canonicalized (sorted lists, `jsonencode`), not byte-equal to the template. Re-plan stability
  after apply is not shown here.
- Workarounds that belong upstream: core `CustomResourceProvider` writes a raw `{"Fn::Sub"}` object (lowered narrowly);
  cdktn re-runs aws-cdk validations in hosted mode (masked). awscc's unique-list validator rejected distinct unknown
  values (`evidence/awscc-dup-list-repro/`) until `cdktn-io/awscc` 1.112.0, which carries a fix (upstream: unmerged).
- CDK Pipelines ([pipelines.md](pipelines.md)): run once in CodePipeline/CodeBuild ([pipelines-live-run.md](pipelines-live-run.md));
  not tried there: removing a wave, V2/`QUEUED`/`PARALLEL` pipelines, connection sources, assets, cross-account
  Stages, narrowed IAM policies, lock contention. The read-back and destroy fixes made after that run are not run on
  AWS. Every pipeline update restarts the execution, so a value Cloud Control reads back in another form than the
  bridge writes (only CodeBuild `EncryptionKey` aliases and action `Configuration` scalars are handled) restarts it on
  every run. A failed create can leave a tainted resource whose refresh fails (awscc): `terraform state rm` it.
  `npm install` needs `--legacy-peer-deps` while `@cdktn/awscc` declares the peer `cdktn ^0.25.1`.
  The CLI fork and the engine must be installed in each build from tarballs you host. The `addStage` refusal patches
  `StageDeployment.fromStage` of the aws-cdk-lib the backend resolves: an app on another copy gets aws-cdk's own error.
