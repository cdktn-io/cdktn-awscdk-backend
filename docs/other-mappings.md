# Token object keys, CfnJson, Events::Rule Ref and Name, Rules, managed policy attachments, pipelines

- **Token object keys.** `Stack.toJsonString` (the backend's `stringify`) resolves with `allowIntrinsicKeys`, as stock
  CloudFormation rendering does. A key that is a token becomes `zipmap([keys], [values])` inside the document's
  `jsonencode`; Terraform sorts and escapes the keys when it evaluates them, so the provider-canonical form holds even
  for keys unknown until apply (`bridge/evidence/round2/console-key-order.txt`). A token key outside a JSON document
  stays aws-cdk's own error, as in stock.
- **`CfnJson` is folded.** Its handler only returns `JSON.parse(Value)`; CloudFormation needs it because a template
  cannot compute a key. The bridge emits no `Custom::AWSCDKCfnJson`: `GetAtt Value` is the value itself, in place.
  The CfnUtils provider's Role and Handler, used by nothing else on this backend, are not emitted, nor the handler's
  file asset. `Ref` on a CfnJson is a synth error. The report warns per folded resource.
- **`Ref` on `AWS::Events::Rule`:** the rule name when `EventBusName` is absent (default bus), else
  `<event_bus_name>|<name>`. The pipe form follows the CloudFormation resource spec (`cfnRefIdentifier`); it is not
  checked against a live stack.
- **`Name` of `AWS::Events::Rule`.** CloudFormation generates a name for a rule without one; Cloud Control does not,
  and its create fails with `InternalFailure` (`Cannot invoke "java.lang.CharSequence.length()" because "this.text" is
  null`; live, awscc 1.112.1, 2026-12-18). The bridge writes `<stack name>-<logical id>`, the name CloudFormation
  generates without its random suffix (the same rule as a nested stack's name). Over 64 characters it is cut and
  ends in `-<8 hex>`, a hash of the whole name, so it stays deterministic and distinct. A nested stack's rules use the
  nested stack's name (`<parent>-<CfnStack logical id>`). Examples: `P-Rule4C995B7F`;
  `construct-hub-live-with-a-long-stack-name-ConstructHubO-0389eb91`. A `Name` in the template, literal or token, is
  kept. A rule on a custom bus gets the same name: rule names are unique per bus, and the bus name stays as given. Each
  generated name is a report loss (`evidence/probes/probes-round2.txt`, `events-rule-name-*`). The fixed name
  changes replacement: see [known-limits.md](known-limits.md).
- **SSM-typed parameters** (`AWS::SSM::Parameter::Value<T>`, `valueForTypedStringParameterV2`). In CloudFormation the
  parameter's value is the SSM name, the `Default` unless the deploy passes another. The bridge emits a variable of
  the parameter's logical id holding that name (default: the `Default`; none: required) and reads the value with
  `data.cfncompat_ssm_parameter_value` of the same name (`_list_value` for a list `T`), at every plan. Context
  `@cdktn/bridge:parameterValues` pins the VALUE instead: no variable, no read.
- **Template `Rules` (`CfnRule`).** An assertion applies where its `RuleCondition` holds. Decided at synth (literals,
  pinned parameters), a false one fails the synth with its `AssertDescription`, as CloudFormation rejects the stack.
  Deploy-time over top-level variables only, it becomes a `validation` of the first variable the `Assert` reads, with
  condition `!RuleCondition || Assert` (`Fn::Equals`, `Not`, `And`, `Or`, `Contains`), so `plan` fails
  (`evidence/console-eval/rules-plan.txt`). An assertion reading anything else (an SSM-typed parameter, a nested
  stack's parameter, a deploy-time pseudo parameter) is a report loss. Rule-only intrinsics (`Fn::EachMemberEquals`,
  `EachMemberIn`, `RefAll`, `ValueOf`, `ValueOfAll`) are synth errors. A validation that reads a second variable needs
  terraform or OpenTofu >= 1.9 (1.8 rejects the reference); the default `retainPolicy` floors are above that.
- **`AWS::IAM::ManagedPolicy` `Roles`/`Users`/`Groups`** (aws-cdk's Role `OverflowPolicy`, `ManagedPolicy({ roles })`)
  move to the `managed_policy_arns` of the role, user or group: Cloud Control's delete of a managed policy does not
  detach it (IAM answers `Cannot delete a policy attached to entities`, live on Construct Hub, 2026-12-18), the
  principal's delete does. The policy gets `create_before_destroy`, so a replacement creates the new policy, updates
  the principal and then deletes the old one. A resource with `DependsOn` the policy also depends on the principal.
  Principals in a flattened nested stack move too. awscc reads the policy's `roles` back as Optional and Computed with
  `UseStateForUnknown` (cdktn-io/awscc 1.112.1), so leaving them out plans no change. A list stays on the policy, with
  a loss per entry, when one entry is not a principal of the module (a literal name, another top-level stack, a list
  token, a deploy-time `Fn::If`), when moving it would make a cycle (the policy refers to the principal), or when the
  principal is also attached by a list that stays, here or in another top-level stack (through an export). Each moved attachment is a report warning
  (`evidence/probes/probes-iam.txt`); the limits are in [known-limits.md](known-limits.md).
- **`aws-cdk-lib/pipelines`:** the pipeline stack synthesizes; a Stage passed to `addStage` (CloudFormation deploy
  actions) and `selfMutation` left on (the stock CLI) are refused. Stages deploy through `TerraformDeployStep`
  ([pipelines.md](pipelines.md)).
- **`ec2.FlowLog` DestinationOptions:** the L2 writes the keys in camelCase into a JSON-typed L1 property; the bridge
  reads them as the schema's `FileFormat`, `HiveCompatiblePartitions`, `PerHourPartition` (a warning per key).
