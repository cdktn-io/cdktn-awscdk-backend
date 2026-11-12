### Cross-stack sweep (branch feat/cross-stack)

Same harness, fork build, awscc fork providers (`plugins-lift/`) and bindings as the lift run; `run-crossstack.sh`.
Compared with `all-lift.json` (907 passes) by `compare-runs.js` (`compare.json`).

| Measure | Lift run | Cross-stack run |
|---|---|---|
| whole app passes (synth + terraform validate) | 907 | **1,174** of 1,493 (78.6%; 81.4% of the 1,443 baseline-OK) |
| fixed / regressed | | 267 / **0** |
| fixed whose old first error was | | cross-stack Export/ImportValue 263, Fn::GetStackOutput 4 |
| synth-fail / validate-fail | 533 / 3 | 264 / 5 |

**First errors that the cross-stack error hid** (11 of the 32 apps failing in both runs whose key changed): 4 `Ref on
AWS::Events::Rule` (bridge-data ref table), 3 `GivenStageConstruct` (pipelines: the bridge writes no CloudFormation
stack artifact, so a pipeline Stage has "no Stack"), 1 `AWS::EC2::FlowLog` property, 2 validate-fails (awscc rejects
`log_group_class = DELIVERY`; cfncompat SSM `value_type = List<String>`), 1 cross-account (now the bridge's clear error,
was aws-cdk's `NoCfnExecutionRoleForCrossAccountRefs`). The other 21 are token-number churn in the same messages.

**New first-error ranking** (269 baseline-OK apps that do not pass, `tables.md`): UpdatePolicy 70, CloudFormation types
absent from awscc 78 (23 types, led by AppSync GraphQLSchema 29), Docker image assets 48, CreationPolicy 7,
GivenStageConstruct 6, Events::Rule Ref 4, nested stacks 3, deploy-time resource Condition 3. Cross-stack is no longer
a first error anywhere; it is recorded in 1 app (cross-account).

**Cross-stack edges** (`crossstack-analysis.json`, from the emitted Terraform manifests):
- 284 apps (264 passing) emit 292 consumer stacks with 308 import edges (producer → consumer); all 308 read through a
  `local` remote state; 477 `ExportsOutput…`/`PublishOutput…` outputs.
- 308/308 edges have the producer in the consumer's manifest `dependencies`. In 3 of them aws-cdk recorded no stack
  dependency (DeployAssert stacks that call `Fn.importValue` with a literal): the bridge added it, with a warning.
- Every exported output of a stock top-level template (482) is a Terraform output of the same name in the bridge's stack.
- The 265 lift-run failures whose error showed an export named after the bridge's reference text (`ExportsOutputFnTf…`):
  256 pass now; the 8 nested-stack apps among them all pass.

### Verifier round (rerun after the fixes, same command)

`run-crossstack.sh` rerun on the fixed bridge, compared with the implementer's run (`all-crossstack-impl.json`,
`compare-verifier.json`): **1,174 of 1,493**, the same pass set. 0 fixed, 0 regressed. The 21 changed first-error keys
are token-number churn in the same messages (`${Token[TOKEN.11]}` → `${Token[TOKEN.14]}`). The cross-stack edge analysis is
unchanged (308 edges, all with the producer in `dependencies`; 482 stock export outputs matched). No integ app uses the
layouts the fixes cover (one Stage per environment with references, token export names, colliding remote-state names,
mutual literal imports); they are covered by the 13 `v-*` cases in `bridge/probes-crossstack.ts`.
