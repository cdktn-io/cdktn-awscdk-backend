# Token object keys, CfnJson, Events::Rule Ref and Name, Rules, pipelines, event source mappings

The exceptions among these, with their exit conditions: [debt-ledger.md](debt-ledger.md).

- **Token object keys.** `Stack.toJsonString` (the backend's `stringify`) resolves with `allowIntrinsicKeys`, as stock
  CloudFormation rendering does. A key that is a token becomes `zipmap([keys], [values])` inside the document's
  `jsonencode`; Terraform sorts and escapes the keys when it evaluates them, so the provider-canonical form holds even
  for keys unknown until apply (`bridge/evidence/round2/console-key-order.txt`). A token key outside a JSON document
  stays aws-cdk's own error, as in stock.
- **`CfnJson` is folded.** Its handler only returns `JSON.parse(Value)`; CloudFormation needs it because a template
  cannot compute a key. The bridge emits no `Custom::AWSCDKCfnJson`: `GetAtt Value` is the value itself, in place.
  The CfnUtils provider's Role and Handler, used by nothing else on this backend, are not emitted, nor the handler's
  file asset (taken out of `AssetManifestBuilder`'s private `files` map; aws-cdk has no public way). `Ref` on a CfnJson is a synth error. The report warns per folded resource.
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
  generated name is a report loss (`evidence/probes/probes-round2.json`, `events-rule-name-*`). The fixed name
  changes replacement: see [known-limits.md](known-limits.md).
- **SSM-typed parameters** (`AWS::SSM::Parameter::Value<T>`, `valueForTypedStringParameterV2`). In CloudFormation the
  parameter's value is the SSM name, the `Default` unless the deploy passes another. The bridge emits a variable of
  the parameter's logical id holding that name (default: the `Default`; none: required) and reads the value with
  `data.cfncompat_ssm_parameter_value` of the same name (`_list_value` for a list `T`), at every plan. Context
  `@cdktn/bridge:parameterValues` pins the VALUE instead: no variable, no read.
- **AWS-specific parameter types** (`AWS::EC2::VPC::Id`, `List<AWS::EC2::Subnet::Id>`) become a `string` or
  `list(string)` variable. CloudFormation checks that the value exists; nothing does here (a loss).
- **Template `Rules` (`CfnRule`).** An assertion applies where its `RuleCondition` holds. Decided at synth (literals,
  pinned parameters), a false one fails the synth with its `AssertDescription`, as CloudFormation rejects the stack.
  Deploy-time over top-level variables only, it becomes a `validation` of the first variable the `Assert` reads, with
  condition `!RuleCondition || Assert` (`Fn::Equals`, `Not`, `And`, `Or`, `Contains`), so `plan` fails
  (`evidence/console-eval/rules-plan.txt`). An assertion reading anything else (an SSM-typed parameter, a nested
  stack's parameter, a deploy-time pseudo parameter) is a report loss. Rule-only intrinsics (`Fn::EachMemberEquals`,
  `EachMemberIn`, `RefAll`, `ValueOf`, `ValueOfAll`) are synth errors. A validation that reads a second variable needs
  terraform or OpenTofu >= 1.9 (1.8 rejects the reference); the default `retainPolicy` floors are above that.
  aws-cdk capitalizes the keys inside the tokens of an assertion; the bridge restores them.
- **`aws-cdk-lib/pipelines`:** the pipeline stack synthesizes; a Stage passed to `addStage` (CloudFormation deploy
  actions) and `selfMutation` left on (the stock CLI) are refused. Stages deploy through `TerraformDeployStep`
  ([pipelines.md](pipelines.md)).
- **`ec2.FlowLog` DestinationOptions:** the L2 writes the keys in camelCase into a JSON-typed L1 property; the bridge
  reads them as the schema's `FileFormat`, `HiveCompatiblePartitions`, `PerHourPartition` (a warning per key).
- **`FunctionName` of `AWS::Lambda::EventSourceMapping`.** aws-cdk's L2 writes `Ref` of the function, its name; Lambda
  returns the ARN, so the name planned an in-place update every time (4 mappings in the Construct Hub run). A `Ref` to a
  function of the same module, also through nested stack parameters and outputs, is written as `<function>.arn`, with a
  report warning. The property is not create-only: a deployed mapping plans no change, and a replaced function an in-place
  update of the mapping (offline plans on hand-written state, both tools, awscc 1.112.1; not applied on AWS). These stay
  as written and can still show the recurring update: alias and version names, literal names, functions of another stack,
  and a `Ref` inside `Fn::Sub`, `Fn::Select` or an `Fn::If` that is decided at deploy time.
- **SNS and SQS policies.** awscc has no resource for `AWS::SNS::TopicPolicy` and `AWS::SQS::QueuePolicy`: like
  `AWS::IAM::Policy` they are split, into one `awscc_sns_topic_inline_policy` per topic and one
  `awscc_sqs_queue_inline_policy` per queue, each with the whole document.
- **Overrides on a reference.** aws-cdk merges an `addPropertyOverride` into an existing value, and does not know the
  object the bridge uses for a reference. The bridge resolves the merge as aws-cdk does for an intrinsic: the later one wins.
- **Lists with a deploy-time `Fn::If` element** are written so that the whole list is unknown while the condition is
  unknown: `validate` otherwise reports the required attributes of the unknown element as missing.
- **`AWS::CDK::Metadata`** is not emitted (a loss): it only feeds aws-cdk's usage analytics.
