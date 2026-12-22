# Nested stacks (flattened)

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
  variable or output is emitted for either. An SSM-typed nested parameter (`valueForTypedStringParameterV2(nested, ...)`)
  reads the name the parent passes, or its `Default`, through one `cfncompat_ssm_parameter_value` in the flattened
  module, shared by every nested parameter with the same type and constant name (no variable: CloudFormation does not
  let a deploy set a nested parameter). A nested output whose `Condition` is deploy-time is dropped (a loss in the
  child's report) unless something reads it; a read is a synth error.
- **Conditions.** A condition on a nested parameter folds when the parent's value is known at synth: a pinned root
  parameter (`@cdktn/bridge:parameterValues`) decides nested conditions, including resource `Condition`s. Unpinned,
  an `Fn::If` becomes a local over the root variable; a resource `Condition` stays a synth error (no `count`).
  A pin names a top-level parameter; a pin on a nested parameter's name is ignored with a warning.
- **The `AWS::CloudFormation::Stack` resource** is not emitted. Its `DependsOn` applies to every resource of the
  nested stack (and theirs); a `DependsOn` on it waits for all of them (none when it has no resources). Its
  `DeletionPolicy` `Retain` is applied to its resources (`retainPolicy`, [removal-policy.md](removal-policy.md)), `Snapshot` only to types that support it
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
  stack's tags, rendered by its L1's tag manager like a top-level stack's ([known-limits.md](known-limits.md#stack-tags)).
  Nested file and image assets go to the root's asset manifest. `tree.json` has the same paths and construct types as stock.
- A `CfnStack` the app builds itself (with its own `templateUrl`) is not a nested stack: it stays an
  `awscc_cloudformation_stack`, and the bridge report warns that CloudFormation is in the deploy path for it. awscc
  requires `stack_name`, which the CloudFormation type lacks: the bridge sets it by the rule above (a loss in the report).

Exceptions and their exit conditions: [debt-ledger.md](debt-ledger.md).
