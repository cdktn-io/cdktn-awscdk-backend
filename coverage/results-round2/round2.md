### Round-2 defect sweep (branch feat/defects-round2)

Same harness, fork build, awscc fork providers (`plugins-lift/`) and bindings as the Docker image asset run;
`run-round2.sh`, compared with `all-dockerassets.json` (1,281 passes) by `compare-runs.js` (`compare.json`).
`analyze-round2.js` wrote `round2-analysis.json` (each target's old first-error apps, first-error ranking).
`validate-fixed-tofu.sh` ran `tofu validate` on every stack of the fixed apps (`tofu-validate-fixed.txt`).

| Measure | Docker image asset run | Round-2 run |
|---|---|---|
| whole app passes (synth + terraform validate) | 1,281 | **1,308** of 1,493 (87.6%; 90.6% of the 1,443 baseline-OK) |
| fixed / regressed | | 27 / **0** |
| synth-fail / validate-fail | 155 / 7 | 128 / 7 |

**Fixed, by old first error:** token used as a map key 21 (aws-eks 11, aws-eks-v2 7, aws-codebuild report groups 2,
aws-iam `condition-with-ref` 1), `Ref` on `AWS::Events::Rule` 5 (aws-events-targets), `AWS::EC2::FlowLog`
DestinationOptions 1 (`aws-ec2/integ.vpc-flow-logs`). The 58 stacks of the 27 fixed apps pass `tofu validate` 1.13.2.

**Changed first error, still failing:** the 10 GivenStageConstruct apps and `pipelines/integ.pipeline-without-prepare`
(was: nested stacks) now fail on the bridge's pipelines refusal. The 2 other changed keys are token-number churn.
A first run of this sweep refused every app with a pipeline and regressed 4 that passed (waves of steps only,
`selfMutation: false`); the refusal was narrowed to a Stage's stacks and the sweep repeated from scratch.

**New first-error ranking** (135 baseline-OK apps that do not pass): CloudFormation types absent from awscc 79,
pipelines refused 11, `CreationPolicy.ResourceSignal` 7, awscc duplicate list value 5 (3 + 2),
`UpdatePolicy.AutoScalingRollingUpdate` 3, deploy-time resource Condition 3, nested stacks 2, then singletons.
Token map keys, Events::Rule Ref and GivenStageConstruct are no longer first errors.

Schema-only: nothing was planned or applied.
