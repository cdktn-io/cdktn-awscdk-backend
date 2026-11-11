# Coverage: nested-stack flattening (A1), before vs after

Both sweeps: `harness.js --list lists/all.txt -j 8 --timeout 120`, the same fork build (seam/synthesis-backend
f6f59c8cb8, which binds NestedStacks to the backend), `NODE_PATH=<fork>/node_modules` (see README, machine-specific).
Before = bridge `main` (7e815fc), run from a copy of `bridge/`; after = branch `feat/nested-flatten`.

| | before | after |
|---|---|---|
| pass (synth + `terraform validate`) | 757 / 1,493 | **775 / 1,493** |
| baseline failures (stock CFN fails too) | 50 | 50 |

`compare-runs.js all-before.json all-after.json` (`compare.json`): 18 fixed, **0 regressed**, 34 changed first-error
keys. 18 of the changes are nested-stack apps that now stop later (14 at `AWS::EKS::Nodegroup`, 1 at cross-stack
`Export`); the others are token numbers inside the same error, plus one app (`core/integ.nested-stack-suppress-template-indentation`)
that reads the nested stack's `templateUrl` and now fails loudly at synth instead of at validate.

The 57 apps with nested stacks (`lists/nested.txt`, from the design study's measure): 18 pass after, 0 before.
Remaining first errors: `AWS::EKS::Nodegroup` 17, a token in a map key (eks) 9, cross-stack `Export` 5, deploy-time
resource `Condition` on `AWS::Region` 3, Docker image assets 2, Cognito UserPool 1, EMRContainers 1, templateUrl read 1.

Fixed apps: aws-apigateway restapi-import.lit; aws-cloudformation core-cross-region-references, core-deps,
nested-stack, nested-stacks-assets, nested-stacks-multi, nested-stacks-multi-refs, nested-stacks-refs3;
aws-codepipeline-actions codepipeline-with-nested-stack; aws-dynamodb global; aws-eks custom-addons, eks-cluster-tags,
eks-grant-access-with-type, eks-hybrid-nodes, eks-standard-access-entry, eks-subnet-updates; aws-s3-deployment
bucket-deployment-cross-stack-ssm-source; cloudformation-include nested-stacks.

## Verifier round (list-typed parameters, unread conditional outputs, policies, `depends_on: []`)

Same harness, fork build and environment, after the verifier-round fixes. `compare-runs.js all-after.json
all-verifyround.json` (`compare-verifier.json`): **775 / 1,493**, 0 fixed, **0 regressed**, 15 changed first-error
keys, all of them token numbers inside the same message (12 eks token-in-map-key, iam condition-with-ref and
permissions-boundary, ssm import-parameter). No app changes outcome.
