# Known limits

- Not supported: cross-account references, `Fn::ImportValue` of an export made outside the app (unless valued by
  context `@cdktn/bridge:importValues`), cross-stack reads from a producer whose backend is neither `local` nor `s3`,
  signal-dependent RollingUpdate fields, `MinActiveInstancesPercent`, `CodeDeployLambdaAliasUpdate`/`StartFleet`, signal
  shapes the user-data rewrite refuses ([signals.md](signals.md); context `@cdktn/bridge:dropUnsupportedPolicies` drops them), user data
  over 16 KB after inlining cfn-init metadata (always an error), executable file assets, template transforms, deploy-time resource/output `Condition`s (synth error; pin the parameter with context
  `@cdktn/bridge:parameterValues`), a deploy-time `Fn::If` inside a JSON document, `aws-cdk-lib/pipelines`, `Ref` on a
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
- An `AWS::Events::Rule` without `Name` gets a fixed name, `<stack name>-<logical id>`
  ([other-mappings.md](other-mappings.md)), where CloudFormation adds a random suffix. A change that replaces the rule
  (a changed `EventBusName`, a `Name` given later) therefore deletes the old rule before creating the new one,
  so the rule matches no events in between; CloudFormation creates the new one first. `create_before_destroy` on such
  a rule fails on the name, unless the bus changes too. A rule whose `Name` is a deploy-time `Fn::If` that can give
  `AWS::NoValue` gets no name and still fails at create. The generated name has not been deployed: the live run that
  found the failure used a workaround name of the same shape.
- `DeletionPolicy: Retain` is recorded as a loss, not enforced. SSM parameters resolve at every plan, not at deploy.
- Assets: `cdk deploy` through the CLI fork publishes them before the engine applies the stack
  ([cli.md](cli.md#assets)); shown on the local emulator for a file asset (Terraform and OpenTofu). Applying the
  Terraform output by hand still needs standalone `cdk-assets` first (Terraform has no dependency edge on the object
  or image). Either way the destinations are the CDK bootstrap bucket and ECR repository, which must exist, and the
  caller's credentials publish (no publishing roles). Image pushes, and a service pulling the image, are not shown,
  neither on the emulator nor against AWS. `cdk gc` would delete these assets (it sees only CloudFormation templates).
- Custom resources: nothing waits for IAM propagation before the first invoke. Lambda log groups can outlive a destroy.
  Responses go to a bridge-owned, unnamed `awscc_s3_bucket` per stack with a 1-day expiration rule; the synthesizer
  option `customResourceResponseBucket: '<name>'` uses an existing bucket instead (no bucket resource, no rule).
- Policy documents are canonicalized (sorted lists, `jsonencode`), not byte-equal to the template. Re-plan stability
  after apply is not shown here.
- Workarounds that belong upstream: core `CustomResourceProvider` writes a raw `{"Fn::Sub"}` object (lowered narrowly);
  cdktn re-runs aws-cdk validations in hosted mode (masked). awscc's unique-list validator rejected distinct unknown
  values (`evidence/awscc-dup-list-repro/`) until `cdktn-io/awscc` 1.112.0, which carries a fix (upstream: unmerged).
