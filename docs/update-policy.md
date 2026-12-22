# UpdatePolicy and CreationPolicy

Cloud Control updates a resource in place and has no way to carry a CloudFormation policy. The bridge maps what it can
(`bridge/src/policies.ts`, `materialize.ts`), the rolling policies through cfncompat's
`cfncompat_autoscaling_update_policy` ([cfncompat RFC 009](https://github.com/cdktn-io/terraform-provider-cfncompat/blob/main/RFCs/009-update-policy-rolling-update.md)), and records every gap in the report's `losses`.
The exceptions, with their exit conditions: [debt-ledger.md](debt-ledger.md).

- **Policy values** are read as CloudFormation applies them: an `Fn::If` decided at synth (around the whole attribute,
  a key or a field) is its branch, `AWS::NoValue` removes it, and `WillReplace` / `IgnoreUnmodifiedGroupSizeProperties`
  are synth-time booleans (`true`, `false`, or that text in any case), through pinned parameters
  (`@cdktn/bridge:parameterValues`), nested parameter defaults and a concrete env's pseudo parameters. A deploy-time
  value there, or a deploy-time `Fn::If` around a policy or key, is a synth error naming its inputs. A deploy-time
  `EnableVersionUpgrade` / `UseOnlineResharding` is a loss (it may be false). aws-cdk capitalizes the keys of a token in
  `cfnOptions.updatePolicy`; an `addOverride` of a whole policy merges beside the L2's keys: both are read as stock
  renders them.
- **`AutoScalingScheduledAction`** (aws-cdk sets it on every Auto Scaling group): nothing is emitted or recorded. When
  an `AWS::AutoScaling::ScheduledAction` targets the group, the group gets `ignore_changes = [min_size, max_size,
  desired_capacity]` and a loss (a size edit in the template is not applied either). Found: a reference to the group
  (also through `Fn.join`), a literal name equal to the group's literal `AutoScalingGroupName`, an action in a flattened
  nested stack (traced through nested parameters and outputs), and an action in another stack of the app (traced
  through the import to the producer's output; the group's stack records the loss, the action's stack a warning).
- **`AutoScalingReplacingUpdate` `WillReplace: true`**: the group gets `create_before_destroy` and `replace_triggered_by`
  a `terraform_data` (`<group>_ReplaceTrigger`) whose input is the replacement triggers present: `LaunchConfigurationName`,
  `LaunchTemplate`, `VPCZoneIdentifier`, `PlacementGroup` (see "ReplacingUpdate trigger" below). Lifecycle hooks, warm
  pools, scaling policies, scheduled actions and ECS capacity providers of the same module (nested stacks included) whose
  createOnly property refers to the group get `create_before_destroy`. cdktn core renders `replace_triggered_by`
  and an output's `depends_on` as `${...}`, which both tools refuse in JSON, so the bridge writes them as plain addresses.
  A group with an explicit `AutoScalingGroupName`
  gets a warning instead, not an error: a replacement fails at apply with AlreadyExists, as in CloudFormation. A
  capacity provider with an explicit `Name` replaced with the group is still a synth error. Loss: the old group is
  destroyed without waiting for signals or capacity on the new one, and a failed apply leaves it deposed instead of
  rolling back to it. A group
  with a `MixedInstancesPolicy` gets a second loss: the policy's launch template is not a trigger (CloudFormation
  documents only the four properties above; its behaviour on a mixed-policy change is unverified).
- **`EnableVersionUpgrade`** (OpenSearch domain), **`UseOnlineResharding`** (ElastiCache replication group): nothing is
  emitted; Cloud Control always updates in place, so when the policy is absent or false a loss says that CloudFormation
  would replace the resource.
- **`AutoScalingRollingUpdate`, `AutoScalingInstanceRefresh`** → `cfncompat_autoscaling_update_policy`
  (`<group>_UpdatePolicy`), wired as the example in cfncompat RFC 009: `auto_scaling_group_name` from the group, `triggers`
  over CloudFormation's roll-trigger list (RollingUpdate: launch configuration, launch template, subnets, placement
  group; InstanceRefresh: launch template, mixed instances policy, subnets, availability zones and zone ids, placement
  group; `""` when absent), the launch template hashed as `sha256(jsonencode([id, launch_template_data]))`.
  - With a launch template or mixed instances policy (mode B) the resource gets it as the desired configuration
    (`launch_template` without `version` for `GetAtt LatestVersionNumber`, a literal number as is;
    `mixed_instances_policy_json` with those versions removed, each field in the Auto Scaling API's JSON type:
    numeric and boolean text become numbers and booleans, numbers in string fields become text) and the group gets
    `ignore_changes = [launch_template, mixed_instances_policy]`. `$Latest`, `$Default`, an unset version, `GetAtt
    DefaultVersionNumber` and a same-stack template whose `ImageId` is an SSM alias (`resolve:ssm:`, Auto Scaling
    refuses AutoRollback for it) are synth errors. A launch configuration rolls in mode A (no desired configuration,
    no rollback, a loss).
  - The resource's create rolls nothing, so a policy added to a deployed group in the same apply as a template
    change leaves the group on its old template until the next change (mode B: the group ignores it), and a deployed
    launch-configuration group moved to a launch template drops `launch_configuration_name` without taking the
    template (apply outcome unverified). Both are in the mode A / mode B loss: apply the policy first, then the change.
  - RollingUpdate maps `MaxBatchSize`, `MinInstancesInService`, `PauseTime`, `SuspendProcesses`; InstanceRefresh maps
    `Strategy` and every preference. Unknown fields are errors.
  - Refused at synth: `WaitOnResourceSignals: true` and `MinSuccessfulInstancesPercent` (cfn-signal,
    [cfncompat RFC 008](https://github.com/cdktn-io/terraform-provider-cfncompat/blob/main/RFCs/008-resource-signal-polyfill.md)), `MinActiveInstancesPercent` (no faithful translation), RollingUpdate with
    InstanceRefresh, InstanceRefresh with `WillReplace: true`. `WillReplace: true` with RollingUpdate replaces (it takes
    precedence, as in CloudFormation) and warns. A RollingUpdate on a mixed instances policy group also triggers on the
    policy (a loss): CloudFormation's RollingUpdate trigger list lacks it, and the group ignores it.
  - Resources of the same stack that refer to the group, a `DependsOn` on it and outputs reading it get `depends_on`
    the update policy, except what the policy itself depends on (an alarm in `AlarmSpecification` that also
    `DependsOn` the group waits for the group only: a cycle otherwise).
  - Version: cfncompat 0.4.0 is the first release with the resource, and `bridge/gen` has no binding for it. The
    bridge emits it as a plain `TerraformResource` with the exact type name (`bridge/src/update-policy.ts`) and
    pins cfncompat `0.4.0`, as in every stack (the `cfncompatVersion` option wins).
- **In-place updates of the group** (a size, subnet or other property edit) need `cdktn-io/awscc` 1.112.0 or later, which
  the bridge pins (1.112.1). Auto Scaling's Cloud Control handler refuses the `SuspendedProcesses` it reads back
  (hashicorp/terraform-provider-awscc#3440), so with `hashicorp/awscc` every such update fails; the fork takes that
  property out of the update.
- **Errors naming the planned cfncompat resource**: `CodeDeployLambdaAliasUpdate`
  (`cfncompat_codedeploy_lambda_alias_update`, [cfncompat RFC 008](https://github.com/cdktn-io/terraform-provider-cfncompat/blob/main/RFCs/008-resource-signal-polyfill.md)); `StartFleet` has none planned. `CreationPolicy` and
  the WaitCondition types are mapped ([signals.md](signals.md)). A resource with a supported and an unsupported policy fails on the
  unsupported one. Context `@cdktn/bridge:dropUnsupportedPolicies: true` drops them instead, one loss each. A key
  CloudFormation does not define for the type is always an error.

## ReplacingUpdate trigger

CloudFormation replaces the group when a trigger property's resolved value changes; Terraform compares the trigger at
plan, when values that come from a resource being created or updated may be unknown, and an unknown counts as a change.
So the trigger holds only what is known at plan and changes when the property would: literal text, parameters, pseudo
parameters, data sources (SSM parameters are read at plan) and other stacks' outputs by value; a resource of the same
module by its `id`; a custom resource by the text of the reference; a launch template version
(`GetAtt LatestVersionNumber`/`DefaultVersionNumber`) by `sha256(jsonencode({id, data}))` over the template's
CloudFormation `LaunchTemplateData` rendered the same way. awscc plans every computed attribute (`id` included) from
state, so `id` is unknown exactly when that resource is created or replaced. `latest_version_number` is planned as the
old value, so it cannot stand for a change.

- **Replaces when CloudFormation would:** a literal or parameter change in the template data or subnets, a new AMI from
  the SSM parameter, a referenced resource replaced (security group, instance profile, cluster, subnet), the launch
  template itself replaced.
- **Misses (false negatives):** an in-place update that changes a referenced attribute's value (a configurable
  attribute such as an `AWS::SSM::Parameter` `Value` read by `GetAtt`), and any change of a custom resource's output
  (or its replacement); both reach the launch template, which gets a new version the group uses for new instances only.
- **Over-triggers (false positives):** a referenced resource replaced while the value the template reads comes out the
  same (a named queue replaced under the same name), and a data source that is itself unknown at plan.
- `bridge/e2e-replace-identity.sh` shows it on `terraform_data` stand-ins with terraform and tofu: re-plan empty; a custom
  resource whose output is unknown at plan and resolves unchanged updates the launch template only (the previous
  trigger replaced the group and five dependents); a replaced security group and a user-data change replace the group
  and its dependents (`bridge/evidence/round3/e2e-replace-identity.txt`).
