### Denominators and pass rates

| Measure | Apps | % of all | % of baseline-OK |
|---|---|---|---|
| all integ apps | 1493 | 100.0% | 103.8% |
| stock CFN synth OK (baseline) | 1438 | 96.3% | 100.0% |
| bridge synth OK | 668 | 44.7% | 46.5% |
| whole app passes (synth + validate) | 665 | 44.5% | 46.2% |
| passes if the DeployAssert stack is ignored | 665 | 44.5% | 46.2% |

Outcomes: synth-fail 770, pass 665, baseline-failure 55, validate-fail 3; indeterminate (assertion-stack construct-time error): 2

### Per module (top 30 by app count)

| Module | Apps | Baseline OK | Pass | Pass (ignore assertion) | Pass % of all | Pass % of baseline-OK |
|---|---|---|---|---|---|---|
| aws-stepfunctions-tasks | 87 | 87 | 43 | 43 | 49% | 49% |
| aws-ecs | 77 | 77 | 37 | 37 | 48% | 48% |
| aws-ec2 | 76 | 70 | 21 | 21 | 28% | 30% |
| aws-rds | 61 | 59 | 51 | 51 | 84% | 86% |
| aws-lambda | 47 | 47 | 29 | 29 | 62% | 62% |
| aws-codepipeline-actions | 45 | 42 | 13 | 13 | 29% | 31% |
| aws-ecs-patterns | 45 | 43 | 19 | 19 | 42% | 44% |
| aws-apigateway | 43 | 42 | 28 | 28 | 65% | 67% |
| aws-appsync | 43 | 42 | 1 | 1 | 2% | 2% |
| aws-codebuild | 41 | 41 | 0 | 0 | 0% | 0% |
| aws-cloudfront | 40 | 39 | 5 | 5 | 13% | 13% |
| aws-dynamodb | 34 | 34 | 25 | 25 | 74% | 74% |
| aws-elasticloadbalancingv2 | 34 | 31 | 21 | 21 | 62% | 68% |
| aws-s3 | 34 | 31 | 24 | 24 | 71% | 77% |
| aws-stepfunctions | 34 | 34 | 10 | 10 | 29% | 29% |
| aws-bedrockagentcore | 33 | 33 | 10 | 10 | 30% | 30% |
| aws-eks | 32 | 32 | 0 | 0 | 0% | 0% |
| aws-cognito | 29 | 28 | 0 | 0 | 0% | 0% |
| aws-s3-deployment | 27 | 27 | 14 | 14 | 52% | 52% |
| aws-iam | 25 | 22 | 15 | 15 | 60% | 68% |
| aws-lambda-event-sources | 25 | 25 | 17 | 17 | 68% | 68% |
| aws-events-targets | 24 | 24 | 12 | 12 | 50% | 50% |
| aws-autoscaling | 23 | 23 | 0 | 0 | 0% | 0% |
| aws-cloudfront-origins | 23 | 23 | 0 | 0 | 0% | 0% |
| custom-resources | 23 | 23 | 16 | 16 | 70% | 70% |
| aws-eks-v2 | 22 | 22 | 3 | 3 | 14% | 14% |
| aws-cloudwatch | 21 | 21 | 20 | 20 | 95% | 95% |
| aws-opensearchservice | 20 | 20 | 14 | 14 | 70% | 70% |
| aws-logs | 19 | 19 | 12 | 12 | 63% | 63% |
| core | 19 | 19 | 5 | 5 | 26% | 26% |

### Baseline (stock CFN) failures

| Reason | Apps | Examples |
|---|---|---|
| app needs user-provided env var/resource (stock CFN synth fails too) | 21 | apigateway/integ.domain-name; apigatewayv2/http/integ.api-domain-name |
| app fails with the stock CFN backend too: «StackAccountRegionNotSpecified» Cannot retrieve valu | 5 | ec2/integ.prefix-list-lookup; ecr/integ.repository-lookup |
| timeout (stock CFN synth) | 5 | lambda-nodejs/integ.bundling-user; lambda-nodejs/integ.dependencies-bun-lock |
| app fails with the stock CFN backend too: <.> (aws-cdk-lib.App) | 4 | codepipeline-actions/integ.cross-account-pipeline-cfn-action; sns-subscriptions/integ.sns-lambda-cross-region |
| app fails with the stock CFN backend too: TypeError: bucketName.match is not a function | 4 | servicecatalog/integ.nested-stack-in-product-stack; servicecatalog/integ.product.encrypted.asset |
| app fails with the stock CFN backend too: «CannotFind» cannot find <aws-cdk-fork>/package | 3 | cloudformation/integ.core-custom-resources-node-18; cloudformation/integ.core-custom-resources-service-timeout |
| app fails with the stock CFN backend too: «StackAccountRegionNotSpecified» Cannot retrieve valu | 2 | ec2/integ.machine-image-cached; ssm/integ.value-from-lookup-with-default |
| app fails with the stock CFN backend too: «CannotFind» cannot find <aws-cdk-fork>/package | 2 | s3/integ.bucket-auto-delete-objects-mixin; s3/integ.bucket-auto-delete-objects |
| app fails with the stock CFN backend too: └─ CdkPipelineStepFunctionsActionStack (aws-cdk-lib.S | 1 | codepipeline-actions/integ.cross-account-pipeline-sfn-action |
| app fails with the stock CFN backend too: [aws-cdk-codepipeline-with-pipeline-triggers/codepipe | 1 | codepipeline-actions/integ.pipeline-with-pipeline-triggers |
| app fails with the stock CFN backend too: «CannotFind» cannot find <aws-cdk-fork>/package | 1 | ec2/integ.client-vpn-endpoint |
| app fails with the stock CFN backend too: «StackAccountRegionNotSpecified» Cannot retrieve valu | 1 | ec2/integ.import-default-vpc.lit |
| app fails with the stock CFN backend too: «PermissionsBoundaryContainsPseudoParameter» The perm | 1 | iam/integ.permissions-boundary |
| app fails with the stock CFN backend too: «StackAccountRegionNotSpecified» Cannot retrieve valu | 1 | kms/integ.key-from-lookup-dummy |

### Ranked blockers (denominator: 773 baseline-OK apps that did not pass)

(a) first error, (b) appears anywhere (static scan of the stock templates plus every recorded error), (c) sole blocker (b-set has exactly this one). Ranked by (b). Individual missing types are in their own table.

| Blocker | Group | (a) first | (b) any | (c) sole | (c) sole, stack under test only |
|---|---|---|---|---|---|
| cross-stack reference (Output Export / Fn::ImportValue) | engine-unsupported | 207 | 294 | 202 | 202 |
| Conditions (Fn::If) | engine-unsupported | 70 | 81 | 32 | 32 |
| UpdatePolicy | engine-unsupported | 65 | 80 | 63 | 63 |
| hosted TerraformStack child breaks stack.node.setContext() | bridge-defect | 68 | 68 | 39 | 39 |
| nested stacks | engine-unsupported | 20 | 60 | 12 | 12 |
| Docker image asset | asset-docker-image | 39 | 48 | 25 | 25 |
| Mappings (Fn::FindInMap) | engine-unsupported | 26 | 32 | 10 | 10 |
| hosted TerraformStack child id (= artifactId) collides with an app construct id | bridge-defect | 7 | 7 | 1 | 1 |
| CreationPolicy | engine-unsupported | 5 | 7 | 2 | 2 |
| cross-region reference (Fn::GetStackOutput) | engine-unsupported | 4 | 6 | 4 | 4 |
| template section Transform |  | 0 | 6 | 0 | 0 |
| CfnInclude |  | 0 | 5 | 0 | 0 |
| Cannot redefine property: Symbol(@aws-cdk/core:customSynthesis) | other | 4 | 4 | 4 | 4 |
| bridge: [cdktn-bridge] <path> (PipelineC660917D): Stack.toJsonString (CcPipeline) property <root>: e | bridge-refusal | 3 | 3 | 3 | 3 |
| «GivenStageConstruct» The given Stage construct ('PipelineStack/Beta') should contain at least one S | other | 3 | 3 | 0 | 0 |
| bridge: [cdktn-bridge] <path> (MyPipelineAED38ECF): Stack.toJsonString (CcPipeline) property <root>: | bridge-refusal | 2 | 2 | 2 | 2 |
| bridge: [cdktn-bridge] <path> (MyLambdaExtensionAFA1476A): AWS::AppConfig::Extension (CcExtension) p | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (JenkinsProviderJenkinsBuildProviderResourceD9231CAC): AWS::CodePipeli | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LTWithVolumeInitRate7F8BB1FD): AWS::EC2::LaunchTemplate (CcLaunchTemp | bridge-refusal | 1 | 1 | 1 | 1 |
| Resolution error: Resolution error: Resolution error: "aws:PrincipalTag/${Token[TOKEN.14]}" is used  | other | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (MyLambdaDirectS3ReadAD1E22A6): AWS::Lambda::Function (CcFunction) pro | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LogGroupLambdaAC756C5B): AWS::Logs::LogGroup (CcLogGroup) property Fi | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LogGroupF5B46931): AWS::Logs::LogGroup (CcLogGroup) property Deletion | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16 are not supported | bridge-refusal | 1 | 1 | 0 | 0 |
| Error: There is already a Construct with name 'CidrRoutingConfig' in TestStack [CidrRoutingConfig] | other | 1 | 1 | 1 | 1 |
| context lookup: availability-zones:account=123456789012:region=us-east-1 | missing-context | 1 | 1 | 1 | 1 |
| CloudAssemblyError: Unable to find artifact with id "aws-cdk-s3-notifications-scoped-permissions" | other | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16,AWS::SecretsManager-2024-0 | bridge-refusal | 1 | 1 | 0 | 0 |
| intrinsic Fn::EachMemberIn | engine-unsupported | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] cdktn:awscc: Ref ${Token[Import-SSM-Parameter.StringParameter.Resource.Logica | bridge-refusal | 1 | 1 | 1 | 1 |
| (any missing CFN type, 27 distinct) | cfn-type-missing | 223 | 279 | 161 | |

### CFN types absent from the bridge-data index (27 types; classes: absent-from-awscc 27 types/279 apps)

| CFN type | Class | awscc resource / nearest | Apps | First | Sole |
|---|---|---|---|---|---|
| AWS::CodeBuild::Project | absent-from-awscc | awscc_bedrock_data_automation_project, awscc_bedrockmantle_project | 73 | 59 | 42 |
| AWS::CloudFront::Distribution | absent-from-awscc | awscc_cloudfront_cache_policy, awscc_cloudfront_cloudfront_origin_access_identity | 54 | 52 | 39 |
| AWS::Cognito::UserPool | absent-from-awscc | awscc_cognito_identity_pool, awscc_cognito_identity_pool_principal_tag | 51 | 48 | 33 |
| AWS::EKS::Nodegroup | absent-from-awscc | awscc_eks_access_entry, awscc_eks_addon | 35 | 0 | 0 |
| AWS::AppSync::GraphQLSchema | absent-from-awscc | awscc_appsync_api, awscc_appsync_api_cache | 29 | 26 | 23 |
| AWS::BedrockAgentCore::GatewayTarget | absent-from-awscc | awscc_bedrockagentcore_api_key_credential_provider, awscc_bedrockagentcore_browser_custom | 9 | 2 | 2 |
| AWS::DocDB::DBCluster | absent-from-awscc | awscc_docdb_db_cluster_parameter_group, awscc_docdb_db_subnet_group | 9 | 9 | 1 |
| AWS::DocDB::DBInstance | absent-from-awscc | awscc_docdb_db_cluster_parameter_group, awscc_docdb_db_subnet_group | 8 | 0 | 0 |
| AWS::Elasticsearch::Domain | absent-from-awscc | awscc_amplify_domain, awscc_apigateway_domain_name | 6 | 6 | 6 |
| AWS::FSx::FileSystem | absent-from-awscc | awscc_efs_file_system, awscc_fsx_data_repository_association | 6 | 6 | 6 |
| AWS::IAM::AccessKey | absent-from-awscc | awscc_iam_group, awscc_iam_group_policy | 4 | 4 | 4 |
| AWS::Serverless::Application | absent-from-awscc | awscc_accountaccess_application, awscc_appconfig_application | 3 | 2 | 0 |
| AWS::EC2::VPNGatewayRoutePropagation | absent-from-awscc | awscc_ec2_application_status_check, awscc_ec2_capacity_manager_data_export | 3 | 0 | 0 |
| AWS::AppMesh::Mesh | absent-from-awscc | - | 2 | 2 | 0 |
| AWS::AppMesh::VirtualRouter | absent-from-awscc | - | 2 | 0 | 0 |
| AWS::AppMesh::Route | absent-from-awscc | awscc_apigatewayv2_route, awscc_apigatewayv2_route_response | 2 | 0 | 0 |
| AWS::AppMesh::VirtualNode | absent-from-awscc | - | 2 | 0 | 0 |
| AWS::AppMesh::VirtualGateway | absent-from-awscc | - | 2 | 0 | 0 |
| AWS::AppMesh::GatewayRoute | absent-from-awscc | awscc_apigateway_gateway_response, awscc_apigateway_request_validator | 2 | 0 | 0 |
| AWS::AppMesh::VirtualService | absent-from-awscc | - | 2 | 0 | 0 |
| AWS::Logs::Transformer | absent-from-awscc | awscc_b2bi_transformer, awscc_glue_ml_transform | 2 | 2 | 2 |
| AWS::SES::ReceiptRule | absent-from-awscc | awscc_ses_configuration_set, awscc_ses_configuration_set_event_destination | 2 | 2 | 2 |
| AWS::WAFv2::WebACL | absent-from-awscc | awscc_wafv2_ip_set, awscc_wafv2_logging_configuration | 1 | 1 | 0 |
| AWS::Pinpoint::App | absent-from-awscc | awscc_accountaccess_application, awscc_amplify_app | 1 | 1 | 0 |
| AWS::EC2::NetworkAclEntry | absent-from-awscc | awscc_ec2_application_status_check, awscc_ec2_capacity_manager_data_export | 1 | 0 | 0 |
| AWS::DataBrew::Recipe | absent-from-awscc | awscc_databrew_dataset, awscc_databrew_job | 1 | 1 | 1 |
| AWS::EMRContainers::VirtualCluster | absent-from-awscc | - | 1 | 0 | 0 |

### Bridge defects and other non-engine failures (every recorded error; group | normalised message)

| Group / message | Apps | First | Examples |
|---|---|---|---|
| bridge-defect | hosted TerraformStack child breaks stack.node.setContext() | 68 | 68 | autoscaling/integ.asg-keypair; autoscaling/integ.asg-lt |
| bridge-defect | hosted TerraformStack child id (= artifactId) collides with an app construct id | 7 | 7 | ecs-patterns/fargate__integ.queue-processing-farga; ecs-patterns/fargate__integ.queue-processing-farga |
| other | Cannot redefine property: Symbol(@aws-cdk/core:customSynthesis) | 4 | 4 | cloudfront/integ.cloudfront-vpc-origin; cloudfront/integ.realtime-log-config |
| bridge-refusal | bridge: [cdktn-bridge] <path> (PipelineC660917D): Stack.toJsonString (CcPipeline) property <root>: expected JSON- | 3 | 3 | codepipeline-actions/integ.cfn-template-from-repo.; codepipeline-actions/integ.lambda-pipeline |
| other | «GivenStageConstruct» The given Stage construct ('PipelineStack/Beta') should contain at least one Stack | 3 | 3 | pipelines/integ.newpipeline-with-codestar-connecti; pipelines/integ.newpipeline-with-vpc |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyPipelineAED38ECF): Stack.toJsonString (CcPipeline) property <root>: expected JSO | 2 | 2 | codepipeline-actions/integ.pipeline-cfn-cross-regi; codepipeline-actions/integ.pipeline-cfn-with-actio |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyLambdaExtensionAFA1476A): AWS::AppConfig::Extension (CcExtension) property Actio | 1 | 1 | appconfig/integ.extension |
| bridge-refusal | bridge: [cdktn-bridge] <path> (JenkinsProviderJenkinsBuildProviderResourceD9231CAC): AWS::CodePipeline::CustomAct | 1 | 1 | codepipeline-actions/integ.pipeline-jenkins |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LTWithVolumeInitRate7F8BB1FD): AWS::EC2::LaunchTemplate (CcLaunchTemplate) propert | 1 | 1 | ec2/integ.launch-template-volume-initialization-ra |
| other | Resolution error: Resolution error: Resolution error: "aws:PrincipalTag/${Token[TOKEN.14]}" is used as the key | 1 | 1 | iam/integ.condition-with-ref |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyLambdaDirectS3ReadAD1E22A6): AWS::Lambda::Function (CcFunction) property FileSys | 1 | 1 | lambda/integ.lambda.s3files-filesystem |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LogGroupLambdaAC756C5B): AWS::Logs::LogGroup (CcLogGroup) property FieldIndexPolic | 1 | 1 | logs/integ.log-group |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LogGroupF5B46931): AWS::Logs::LogGroup (CcLogGroup) property DeletionProtectionEna | 1 | 1 | logs/integ.loggroup-deletionprotection |
| bridge-refusal | bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16 are not supported | 1 | 1 | rds/integ.serverless-cluster-secret-rotation-custo |
| other | Error: There is already a Construct with name 'CidrRoutingConfig' in TestStack [CidrRoutingConfig] | 1 | 1 | route53/integ.cidr-routing-config |
| other | CloudAssemblyError: Unable to find artifact with id "aws-cdk-s3-notifications-scoped-permissions" | 1 | 1 | s3/integ.bucket.notifications-scoped-permissions |
| bridge-refusal | bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16,AWS::SecretsManager-2024-09-16,AWS::Sec | 1 | 1 | secretsmanager/integ.hosted-rotation |
| bridge-refusal | bridge: [cdktn-bridge] cdktn:awscc: Ref ${Token[Import-SSM-Parameter.StringParameter.Resource.LogicalID.9]}: no s | 1 | 1 | ssm/integ.import-parameter |
| bridge-refusal | bridge: [cdktn-bridge] <path> (StateMachineWithCMKEncryptionConfiguration10773462): AWS::StepFunctions::StateMach | 1 | 1 | stepfunctions/integ.state-machine-and-activity-cmk |
| bridge-refusal | bridge: [cdktn-bridge] <path> (StateMachineWithCMKWithCWLEncryptionE07EB791): AWS::StepFunctions::StateMachine (C | 1 | 1 | stepfunctions/integ.state-machine-cmk-with-cwl-enc |
| bridge-refusal | bridge: [cdktn-bridge] <path> (Canary11957FE2): AWS::Synthetics::Canary (CcCanary) property KmsKeyArn: a CloudFor | 1 | 1 | synthetics/integ.canary-environment-variables-encr |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyBucketF68F3FF0): AWS::S3::Bucket (CcBucket) property BogusProperty: unknown prop | 1 | 1 | core/integ.cloudformation-validate-plugin |
| other | «NoCfnExecutionRoleForCrossAccountRefs» Stack "CrossAccountMultiConsumerOne" cannot reference {CrossAccountMul | 1 | 1 | core/integ.cross-account-references-multi-consumer |
| other | «GivenStageConstruct» The given Stage construct ('CdkPipelineInvestigationStack/Prod') should contain at least | 1 | 1 | pipelines/integ.newpipeline-reduce-stagerole-scope |
| other | «GivenStageConstruct» The given Stage construct ('PipelineStackSinglePublisher/Beta') should contain at least  | 1 | 1 | pipelines/integ.newpipeline-single-publisher |

First-error groups: engine-unsupported 399, cfn-type-missing 223, bridge-defect 75, asset-docker-image 39, bridge-refusal 18, other 15, validate-error 3, missing-context 1

Timings (ms per app, 2 synth passes + validate): {"appsMsTotal":9445312,"meanMs":6326,"p50":5784,"p95":8547,"p99":10043,"max":240059,"slowest":[["aws-lambda-nodejs__test__integ.dependencies-pnpm",240059],["aws-lambda-nodejs__test__integ.dependencies-bun",240035],["aws-lambda-nodejs__test__integ.bundling-user",240024],["aws-lambda-nodejs__test__integ.dependencies-bun-lock",240021],["aws-lambda-nodejs__test__integ.latest",120409]]}
Other: {"firstErrorInAssertionStack":2,"failedAppsWithErrorInBothStackKinds":204,"failedAppsOnlyAssertionErrors":0,"failedAppsUncaughtErrors":376,"lossesInPassingApps":[["<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",100],["<x> Metadata.aws:cdk:do-not-refactor dropped",18],["my<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",10],["myapi<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",7],["myapi<x> Metadata.aws:cdk:do-not-refactor dropped",7],["Key961B73FD <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",4],["keyFEDD6EC0 <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",3],["corsapitest<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",2],["corsapitest<x> Metadata.aws:cdk:do-not-refactor dropped",2],["lambdarestapi<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",2]],"passingResourceTypes":214,"passingResources":9297,"passingDataSources":702,"validateFailures":3}
