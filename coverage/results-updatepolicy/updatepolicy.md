### UpdatePolicy sweep (branch feat/update-policy)

Same harness, fork build, awscc fork providers (`plugins-lift/`) and bindings as the cross-stack run; `run-updatepolicy.sh`
(default) and `run-updatepolicy.sh --drop` (context `@cdktn/bridge:dropUnsupportedPolicies: true`, `drop/`). Both compared
with `all-crossstack.json` (1,174 passes) by `compare-runs.js` (`compare.json`, `drop/compare.json`).

| Measure | Cross-stack run | UpdatePolicy run | With the opt-in drop |
|---|---|---|---|
| whole app passes (synth + terraform validate) | 1,174 | **1,236** of 1,493 (82.8%; 85.7% of the 1,443 baseline-OK) | **1,248** |
| fixed / regressed | | 62 / **0** | 74 / **0** |
| fixed whose old first error was | | UpdatePolicy 62 | UpdatePolicy 67, CreationPolicy 7 |
| synth-fail / validate-fail | 264 / 5 | 200 / 7 | |

**The 70 apps whose first error was UpdatePolicy:** 62 pass. 5 now fail on the unsupported key, by name:
`UpdatePolicy.AutoScalingRollingUpdate` 3 (`autoscaling/integ.asg-lt`, `autoscaling/integ.asg-update-policy`,
`cloudformation-include/integ.autoscaling-update-policy`), `UpdatePolicy.AutoScalingInstanceRefresh` 1
(`autoscaling/integ.asg-instance-refresh-update-policy`), `UpdatePolicy.CodeDeployLambdaAliasUpdate` 1
(`codedeploy/lambda/integ.deployment-group`). 3 now show the error the policy hid: `autoscaling/integ.asg-w-elbv2` and
`codedeploy/server/integ.deployment-group-multiple-load-balancers` (validate: awscc's unique-list validator on unknown
values, the known `awscc-dup-list-repro`), `autoscaling/integ.asg-deletion-protection` (`CloudAssemblyError: Unable to find
artifact`). The 7 CreationPolicy apps now fail on `CreationPolicy.ResourceSignal`. The other 20 changed first-error keys
are token-number churn in the same messages.

**With the opt-in drop:** those 12 (5 UpdatePolicy + 7 ResourceSignal) pass as well; nothing that passes by default fails.

**New first-error ranking** (207 baseline-OK apps that do not pass): CloudFormation types absent from awscc 78 (16 types),
Docker image assets 48, `"${Token}:aud"` map key 17, `CreationPolicy.ResourceSignal` 7, GivenStageConstruct 6,
Events::Rule Ref 4, `UpdatePolicy.AutoScalingRollingUpdate` 3, awscc duplicate list value 5 (3 + 2), deploy-time
resource Condition 3, nested stacks 3, `UpdatePolicy.AutoScalingInstanceRefresh` 1, `UpdatePolicy.CodeDeployLambdaAliasUpdate` 1.

**What was emitted** (from the Terraform JSON of the default run): 52 Auto Scaling groups in 24 apps got
`create_before_destroy` + `replace_triggered_by` a `terraform_data` (input `LaunchConfigurationName` + `VPCZoneIdentifier`
in all 52: the integ apps use launch configurations), and 52 lifecycle hooks got `create_before_destroy` with them. No
capacity provider was replaced with a group. 2 groups (1 app, `autoscaling/integ.custom-scaling`, the only app with a
scheduled action) got `ignore_changes` on the sizes. All 24 + 1 apps pass terraform validate. Schema-only: nothing was
planned or applied against AWS.
