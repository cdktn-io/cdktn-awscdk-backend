### Docker image asset sweep (branch feat/docker-assets)

Same harness, fork build, awscc fork providers (`plugins-lift/`) and bindings as the UpdatePolicy run;
`run-dockerassets.sh`, compared with `all-updatepolicy.json` (1,236 passes) by `compare-runs.js` (`compare.json`).
`analyze-dockerassets.js` wrote `docker-analysis.json` (manifest comparison, the 48 apps, first-error ranking).

| Measure | UpdatePolicy run | Docker image asset run |
|---|---|---|
| whole app passes (synth + terraform validate) | 1,236 | **1,281** of 1,493 (85.8%; 88.8% of the 1,443 baseline-OK) |
| fixed / regressed | | 45 / **0** |
| fixed whose old first error was | | Docker image asset 45 |
| synth-fail / validate-fail | 200 / 7 | 155 / 7 |

**The 48 apps whose first error was a Docker image asset:** 45 pass. 3 now show the next error, by name:
`aws-bedrockagentcore/agentcore/gateway/integ.gateway-with-runtime-m2m` (`AWS::BedrockAgentCore::GatewayTarget` absent
from awscc 1.109.0), `aws-eks/integ.eks-service-account-sdk-call` (`"${Token}:aud"` map key, the known IAM condition-key
case), `aws-events-targets/ecs/integ.event-fargate-task` (`Ref` on `AWS::Events::Rule`, conditional ref table entry).
The other 22 changed first-error keys are token-number churn in the same messages.

**Manifest against stock, every integ app with an image asset:** 48 apps, 48 manifests, 53 images (52 directory, 1
executable: `integ.assets-tarball`). All 48 `dockerImages` sections equal the stock manifest of the same name apart
from `assumeRoleArn`, present in all 53 stock destinations and absent from the bridge's (the file-asset decision:
publish with the caller's credentials). The destination key's 8-hex suffix hashes the destination and so differs too.
Not compared: the stock manifest's `files` entry for the stack template (the bridge has no template).

**New first-error ranking** (162 baseline-OK apps that do not pass): CloudFormation types absent from awscc 79,
`"${Token}:aud"` map key 18, `CreationPolicy.ResourceSignal` 7, GivenStageConstruct 6 (+4 variants), Events::Rule
Ref 5, `UpdatePolicy.AutoScalingRollingUpdate` 3, awscc duplicate list value 5 (3 + 2), deploy-time resource Condition 3,
nested stacks 3, token map key 2, then singletons. Docker image assets are no longer a first error.

Schema-only: nothing was built, published, planned or applied; no image was pulled.
