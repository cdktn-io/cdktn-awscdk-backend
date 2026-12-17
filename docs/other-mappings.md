# Token object keys, CfnJson, Events::Rule Ref, pipelines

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
- **`aws-cdk-lib/pipelines`:** the pipeline stack synthesizes; a Stage passed to `addStage` (CloudFormation deploy
  actions) and `selfMutation` left on (the stock CLI) are refused. Stages deploy through `TerraformDeployStep`
  ([pipelines.md](pipelines.md)).
- **`ec2.FlowLog` DestinationOptions:** the L2 writes the keys in camelCase into a JSON-typed L1 property; the bridge
  reads them as the schema's `FileFormat`, `HiveCompatiblePartitions`, `PerHourPartition` (a warning per key).
