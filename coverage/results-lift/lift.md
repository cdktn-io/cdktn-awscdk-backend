# Coverage: awscc with four suppressed types lifted

Sweep: `run-lift.sh` (`harness.js --list lists/all.txt -j 8 --timeout 120`), the same aws-cdk fork build as the
nested-flatten verifier round (seam/synthesis-backend f6f59c8cb8), `NODE_PATH=<fork>/node_modules`. Changes against
that round: the awscc provider binary is a local fork build (1.109.0 plus `AWS::CloudFront::Distribution`,
`AWS::Cognito::UserPool`, `AWS::CodeBuild::Project`, `AWS::EKS::Nodegroup`; plugin dir `plugins-lift/`), and
`bridge/awscc-generated` + `bridge/bridge-data/` are generated from that fork's schema (cdktn-awscc branch
`feat/awscc-lift`). No bridge source change.

| | verifier round | lift |
|---|---|---|
| pass (synth + `terraform validate`) | 775 / 1,493 | **907 / 1,493** |
| synth-fail | 665 | 533 |
| validate-fail | 3 | 3 (the same three apps) |
| baseline failures (stock CFN fails too) | 50 | 50 |

`compare-runs.js all-verifyround.json all-lift.json` (`compare.json`): **132 fixed, 0 regressed**, 68 changed
first-error keys. Fixed apps by previous first error: CodeBuild Project 41, CloudFront Distribution 40, Cognito
UserPool 35, EKS Nodegroup 16. By module: aws-cloudfront 27, aws-cognito 27, aws-codebuild 24, aws-eks 12,
aws-cloudfront-origins 11, aws-codepipeline-actions 9, aws-apigateway 4, aws-stepfunctions-tasks 4, pipelines 4,
aws-eks-v2 2, aws-route53-targets 2, and one each in aws-apigatewayv2-authorizers, aws-events-targets, aws-lambda,
aws-opensearchservice, aws-s3-deployment, aws-scheduler-targets.

Of the 183 apps whose first error was one of the four types, 132 pass; the other 51 now stop at: cross-stack
`Export` 36, `BedrockAgentCore::GatewayTarget` 6, `AppSync::GraphQLSchema` 3, Docker image assets 2, a token in a
map key 4 (2 codebuild report-group, 2 eks-v2 OIDC `:aud`).

## Apps whose only static blocker was a lifted type (`lift-analysis.json`)

135 apps had static blockers made only of the four types; 118 pass now.

| Type | Apps | Pass | Next first error for the rest |
|---|---|---|---|
| Cognito UserPool | 35 | 35 | |
| CloudFront Distribution | 40 | 40 | |
| CodeBuild Project | 55 | 41 | pipelines: Stage construct without a Stack 6, cross-stack `Export` 3, stage stacks need the CFN backend 3; codebuild report-group: token in a map key 2 |
| EKS Nodegroup | 5 | 2 | eks-v2: token in a map key (`<oidc issuer>:aud`) 3 |

## First-error ranking after the lift (baseline-OK apps that fail, 533 + 3)

| Kind | Apps |
|---|---|
| cross-stack `Export` / `Fn::ImportValue` | 273 |
| CFN types absent from awscc | 78 (AppSync GraphQLSchema 29, DocDB DBCluster 9, BedrockAgentCore GatewayTarget 8, Elasticsearch Domain 6, FSx FileSystem 6, IAM AccessKey 4, ...) |
| `UpdatePolicy` / `CreationPolicy` | 70 / 7 |
| other | 60 (token in a map key 19, pipelines stage shape 6, `Fn::GetStackOutput` 4, deploy-time `Condition` 3, nested stacks 3, duplicate-list validate 3, ...) |
| Docker image assets | 48 |

Before the lift the order was: missing types 252, `Export` 237, `UpdatePolicy`/`CreationPolicy` 77, other 56,
Docker 46. `tables.md`, `summary.json` and `missing-types.json` are the full tables.

## Not shown

`validate` checks the configuration against the provider schema only. Nothing here says the lifted types create,
read, update, delete or import correctly against AWS; no app was planned or applied. CodeBuild
`triggers.filter_groups` renders unset filter fields as `null` (Terraform requires every field of an object type);
two apps exercise it (codebuild github-org-webhook, github-webhook-batch) and pass validate.
