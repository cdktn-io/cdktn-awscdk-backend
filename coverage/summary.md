| set | attempted | stock-CFN baseline ok | synth ok | validate ok | % of attempted (validate) | % of baseline-ok (validate) |
|---|---|---|---|---|---|---|
| aws-ecs-patterns | 45 | 43 | 19 (42%) | 19 (42%) | 42% | 44% |
| sample | 105 | 101 | 53 (50%) | 53 (50%) | 50% | 52% |

| group | reason (first error) | apps | static: contain | static: sole | examples |
|---|---|---|---|---|---|
| engine-unsupported | cross-stack reference (Output Export / Fn::ImportValue) | 18 | 20 | 17 | ecs-patterns/fargate__integ.alb-fargate-service-ipv6; ecs-patterns/fargate__integ.alb-fargate-service-smart-d |
| asset-docker-image | Docker image asset | 12 | 14 | 13 | ecs-patterns/fargate__integ.asset-image; ecs-patterns/fargate__integ.circuit-breaker-queue-proce |
| engine-unsupported | UpdatePolicy | 11 | 12 | 12 | ecs-patterns/ec2__integ.alb-ecs-service-command-entry-p; ecs-patterns/ec2__integ.application-load-balanced-ecs-s |
| engine-unsupported | Conditions (Fn::If) | 7 | 8 | 6 | dynamodb/integ.dynamodb-v2.ondemand; dynamodb/integ.dynamodb.kinesis-stream |
| bridge-defect | hosted TerraformStack child breaks stack.node.setContext() | 5 |  |  | ecs-patterns/ec2__integ.multiple-application-load-balan; ecs-patterns/fargate__integ.l3-autocreate |
| harness-limitation | app needs user-provided env var/resource (stock CFN synth fails too) | 4 |  |  | ecs-patterns/ec2__integ.tls-network-load-balanced-ecs-s; ecs-patterns/fargate__integ.tls-network-load-balanced-f |
| bridge-defect | hosted TerraformStack child id (= artifactId) collides with an app construct id | 3 |  |  | ecs-patterns/fargate__integ.queue-processing-fargate-se; ecs-patterns/fargate__integ.queue-processing-fargate-se |
| engine-unsupported | Mappings (Fn::FindInMap) | 3 | 3 | 2 | ec2/integ.vpc-flow-logs-firehose; kinesisfirehose/integ.http-endpoint |
| engine-unsupported | nested stacks | 2 | 4 | 2 | cloudformation/integ.nested-stacks-assets; dynamodb/integ.table-skip-replica-deletion |
| cfn-type-missing | type:AWS::CloudFront::Distribution | 2 | 2 | 2 | cloudfront-origins/integ.rest-api-origin; cloudfront/integ.cloudfront-geo-restrictions |
| cfn-type-missing | type:AWS::CodeBuild::Project | 2 | 3 | 2 | codebuild/integ.project-fleet-overflow-behavior; events-targets/codebuild__integ.project-events |
| engine-unsupported | cross-stack/region Fn::GetStackOutput | 2 |  |  | core/integ.cross-region-references-weak; core/integ.same-region-references-weak-string-list |
| cfn-type-missing | type:AWS::AppSync::GraphQLSchema | 1 | 1 | 1 | appsync/integ.appsync-lambda |
| cfn-type-missing | type:AWS::Cognito::UserPool | 1 | 1 | 1 | cognito/integ.user-pool-idp.google |
| cfn-type-missing | type:AWS::DocDB::DBCluster | 1 | 1 |  | docdb/integ.cluster-removal-policy-snapshot |
| cfn-type-missing | type:AWS::Elasticsearch::Domain | 1 | 1 | 1 | elasticsearch/integ.elasticsearch |
| cfn-type-missing | type:AWS::FSx::FileSystem | 1 | 1 | 1 | fsx/integ.lustre-file-system-storage-type |
| harness-limitation | app fails with the stock CFN backend too: TypeError: bucketName.match is not a function | 1 |  |  | servicecatalog/integ.product.encrypted.asset |
| harness-limitation | app fails with the stock CFN backend too: <.> (aws-cdk-lib.App) | 1 |  |  | sns-subscriptions/integ.sns-sqs-cross-region.lit |

static blockers (cfn-ok apps that did not pass): contain / sole
20	17	cross-stack reference (Output Export / Fn::ImportValue)
14	13	Docker image asset
12	12	UpdatePolicy
8	6	Conditions (Fn::If)
4	2	nested stacks
3	2	type:AWS::CodeBuild::Project
3	2	Mappings (Fn::FindInMap)
2	2	type:AWS::CloudFront::Distribution
1	1	type:AWS::AppSync::GraphQLSchema
1	1	type:AWS::Cognito::UserPool
1	0	type:AWS::DocDB::DBCluster
1	0	type:AWS::DocDB::DBInstance
1	1	CreationPolicy
1	0	type:AWS::EKS::Nodegroup
1	1	type:AWS::Elasticsearch::Domain
1	1	type:AWS::FSx::FileSystem

failed 78 of 150
