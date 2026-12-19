# Known limits

- Not supported: cross-account references, `Fn::ImportValue` of an export made outside the app (unless valued by
  context `@cdktn/bridge:importValues`), cross-stack reads from a producer whose backend is neither `local` nor `s3`,
  signal-dependent RollingUpdate fields, `MinActiveInstancesPercent`, `CodeDeployLambdaAliasUpdate`/`StartFleet`, signal
  shapes the user-data rewrite refuses ([signals.md](signals.md); context `@cdktn/bridge:dropUnsupportedPolicies` drops them), user data
  over 16 KB after inlining cfn-init metadata (always an error), executable file assets, template transforms, deploy-time resource/output `Condition`s (synth error; pin the parameter with context
  `@cdktn/bridge:parameterValues`), a deploy-time `Fn::If` inside a JSON document, `aws-cdk-lib/pipelines` stage deployments (`addStage`) and
  self-mutation (use `TerraformDeployStep`, [pipelines.md](pipelines.md)), and `Ref` on a `CfnJson`.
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
- `DeletionPolicy: Retain` becomes `lifecycle { destroy = false }` (`retainPolicy`, [removal-policy.md](removal-policy.md)):
  destroy and replacement forget the object, but on Terraform a resource removed from the app is deleted (OpenTofu
  forgets it). Under `forget` a stack needs `targetVersions` terraform >= 1.16.3 and OpenTofu >= 1.12.4 (the bridge's
  default when none are declared). `Snapshot` keeps the resource and
  takes no snapshot; `UpdateReplacePolicy: Retain` alone is dropped. SSM parameters resolve at every plan, not at deploy.
- A stack's explicit `synthesizer`: only `CliCredentialsStackSynthesizer` and `DefaultStackSynthesizer` without role
  props, and only for their asset destinations ([assets.md](assets.md)). Refused: role props (assets are published and
  Terraform deploys with the caller's credentials), `LegacyStackSynthesizer`, `BootstraplessSynthesizer`,
  `AppStagingSynthesizer`, any other or subclassed synthesizer. Needs a seam with `requestedStackSynthesizer`
  ([cdktn-io/aws-cdk#1](https://github.com/cdktn-io/aws-cdk/pull/1), not yet on `seam/synthesis-backend-v2.278.0`);
  without it every explicit synthesizer fails with `TemplateRequiresCloudFormationBackend`.
- Assets: `cdk deploy` through the CLI fork publishes them before the engine applies the stack
  ([cli.md](cli.md#assets)); shown on the local emulator for a file asset (Terraform and OpenTofu). Applying the
  Terraform output by hand still needs standalone `cdk-assets` first (Terraform has no dependency edge on the object
  or image). Either way the destinations are the CDK bootstrap bucket and ECR repository, which must exist, and the
  caller's credentials publish (no publishing roles). An image push and a Lambda function running the image pass on AWS with both tools
  ([results-history-3.md](results-history-3.md#2026-12-16-docker-image-asset-on-aws)), not on the emulator; no other service pulling an image was tried. `cdk gc` would delete these assets (it sees only CloudFormation templates).
- Custom resources: nothing waits for IAM propagation before the first invoke. Lambda log groups can outlive a destroy.
  Responses go to a bridge-owned, unnamed `awscc_s3_bucket` per stack with a 1-day expiration rule; the synthesizer
  option `customResourceResponseBucket: '<name>'` uses an existing bucket instead (no bucket resource, no rule).
- Managed policy attachments ([other-mappings.md](other-mappings.md)): a `Roles`/`Users`/`Groups` list that stays on
  an `AWS::IAM::ManagedPolicy` (see there why) still fails the policy's destroy or replacement with `Cannot delete a
  policy attached to entities` until it is detached by hand; so does a retained principal (destroy forgets it) with a
  policy that is not retained. A principal that lists `ManagedPolicyArns` and is attached by a list that stays never
  converges: each apply detaches the policy and the next attaches it again (a loss says so). The same holds for a
  principal with a moved policy that a policy outside the module names literally or from a nested stack of another
  stack (the bridge only sees another top-level stack's own policies, through exports). A principal that gets a
  moved policy now owns its attachments: one made outside the app shows in its plan and is detached at apply. A
  replacement of a named policy that keeps the name fails at create, as in CloudFormation. Something with `DependsOn` a
  nested stack waits for that stack's policies, not for a principal outside it. Live on AWS for a role and its
  overflow policies only (`bridge/e2e-managed-policy-destroy.sh`, [results.md](results.md)): users, groups, nested
  and cross-stack principals are synth + validate only.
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

## Stack tags

CloudFormation copies a stack's tags (`new Stack(app, id, { tags })`, `stack.tags`) onto the resources it creates;
aws-cdk only writes them to the cloud assembly. The bridge sets them at synth on each L1's own aws-cdk tag manager
(`TagManager.of(l1).setTag`, priority 0) before it reads the L1's properties, and takes them off again afterwards. So
aws-cdk picks the property (`Tags`, `UserPoolTags`, `HostedZoneTags`, `FileSystemTags`, ...) and the format (list, map,
`PropagateAtLaunch: true` on an Auto Scaling group), and a tag of the resource's own (props, `Tags.of`) wins on the same
key. A nested stack's resources get the chain of [nested-stacks.md](nested-stacks.md). Tags are in the tag manager's
order (by key, `localeCompare`), the order of the CloudFormation template.

- **Raw `CfnResource`** (no tag manager, for example the role and handler of aws-cdk's core `CustomResourceProvider`):
  the bridge builds a `TagManager` itself over the resolved property its awscc binding names. That is the one
  top-level property ending in `Tags` that is a string map or free-form JSON (`TagType.MAP`), a list of
  `Key`/`Value`/`PropagateAtLaunch` objects (`AUTOSCALING_GROUP`) or a list of `Key`/`Value` objects (`STANDARD`).
  The resource's own tags are its initial tags, so they win. A type with no such property gets nothing (no loss); one
  with more than one gets no stack tags and a loss naming them. A generated L1 without a tag manager (for example
  `glue.CfnCustomEntityType`) is a type CloudFormation does not tag either: no tags, no loss.
- **Differences from CloudFormation:** a tag removed on the resource (`Tags.of(r).remove(key)`) stays removed, where
  CloudFormation would still copy the stack tag. The `aws:cloudformation:*` system tags are not emulated, and stack tags
  with an `aws:` key are skipped. CloudFormation documents that propagation "varies by resource type"; the bridge tags
  every resource that has a tag manager or a tag property. `cdk deploy --tags` (stack tags given at deploy time) is not
  supported.
- **No stack tags, recorded as a loss:** an L1 whose tag property is replaced by `addPropertyOverride`, a raw resource
  whose map-shaped tags are JSON text, and the raw resource with several tag properties above.
- **Synth errors:** tags given as one token or one `Fn::If` (aws-cdk cannot add literal tags to it), and a list item
  that is a deploy-time `Fn::If` whose branches can set the key of a stack tag (the key would appear twice).
- **Order:** a tag list in the tag manager's order differs from the code-point order earlier bridge builds wrote
  (`aws-cdk:*` keys now come before upper-case ones). Lists whose CloudFormation schema has no
  `insertionOrder: false` (for example `awscc_ec2_subnet`'s `tags`) are ordered in awscc (no `Multiset` plan modifier), so a
  stack applied with an earlier build would see an in-place tag update (read from the provider source, not planned).
