### Denominators and pass rates

| Measure | Apps | % of all | % of baseline-OK |
|---|---|---|---|
| all integ apps | 1493 | 100.0% | 103.5% |
| stock CFN synth OK (baseline) | 1443 | 96.7% | 100.0% |
| bridge synth OK | 1315 | 88.1% | 91.1% |
| whole app passes (synth + validate) | 1308 | 87.6% | 90.6% |
| passes if the DeployAssert stack is ignored | 1309 | 87.7% | 90.7% |

Outcomes: pass 1308, synth-fail 128, baseline-failure 50, validate-fail 7; indeterminate (assertion-stack construct-time error): 0

### Per module (top 30 by app count)

| Module | Apps | Baseline OK | Pass | Pass (ignore assertion) | Pass % of all | Pass % of baseline-OK |
|---|---|---|---|---|---|---|
| aws-stepfunctions-tasks | 87 | 87 | 85 | 85 | 98% | 98% |
| aws-ecs | 77 | 77 | 76 | 76 | 99% | 99% |
| aws-ec2 | 76 | 70 | 60 | 60 | 79% | 86% |
| aws-rds | 61 | 59 | 56 | 56 | 92% | 95% |
| aws-lambda | 47 | 47 | 46 | 46 | 98% | 98% |
| aws-codepipeline-actions | 45 | 42 | 41 | 41 | 91% | 98% |
| aws-ecs-patterns | 45 | 43 | 43 | 43 | 96% | 100% |
| aws-apigateway | 43 | 42 | 42 | 42 | 98% | 100% |
| aws-appsync | 43 | 42 | 14 | 14 | 33% | 33% |
| aws-codebuild | 41 | 41 | 41 | 41 | 100% | 100% |
| aws-cloudfront | 40 | 39 | 38 | 38 | 95% | 97% |
| aws-dynamodb | 34 | 34 | 32 | 32 | 94% | 94% |
| aws-elasticloadbalancingv2 | 34 | 31 | 29 | 29 | 85% | 94% |
| aws-s3 | 34 | 31 | 30 | 30 | 88% | 97% |
| aws-stepfunctions | 34 | 34 | 32 | 32 | 94% | 94% |
| aws-bedrockagentcore | 33 | 33 | 24 | 24 | 73% | 73% |
| aws-eks | 32 | 32 | 32 | 32 | 100% | 100% |
| aws-cognito | 29 | 28 | 27 | 27 | 93% | 96% |
| aws-s3-deployment | 27 | 27 | 27 | 27 | 100% | 100% |
| aws-iam | 25 | 22 | 21 | 21 | 84% | 95% |
| aws-lambda-event-sources | 25 | 25 | 25 | 25 | 100% | 100% |
| aws-events-targets | 24 | 24 | 23 | 23 | 96% | 96% |
| aws-autoscaling | 23 | 23 | 18 | 18 | 78% | 78% |
| aws-cloudfront-origins | 23 | 23 | 23 | 23 | 100% | 100% |
| custom-resources | 23 | 23 | 22 | 22 | 96% | 96% |
| aws-eks-v2 | 22 | 22 | 22 | 22 | 100% | 100% |
| aws-cloudwatch | 21 | 21 | 21 | 21 | 100% | 100% |
| aws-opensearchservice | 20 | 20 | 20 | 20 | 100% | 100% |
| aws-logs | 19 | 19 | 14 | 14 | 74% | 74% |
| core | 19 | 19 | 16 | 17 | 84% | 84% |

### Baseline (stock CFN) failures

| Reason | Apps | Examples |
|---|---|---|
| app needs user-provided env var/resource (stock CFN synth fails too) | 21 | apigateway/integ.domain-name; apigatewayv2/http/integ.api-domain-name |
| app fails with the stock CFN backend too: «StackAccountRegionNotSpecified» Cannot retrieve valu | 5 | ec2/integ.prefix-list-lookup; ecr/integ.repository-lookup |
| app fails with the stock CFN backend too: <.> (aws-cdk-lib.App) | 4 | codepipeline-actions/integ.cross-account-pipeline-cfn-action; sns-subscriptions/integ.sns-lambda-cross-region |
| app fails with the stock CFN backend too: TypeError: bucketName.match is not a function | 4 | servicecatalog/integ.nested-stack-in-product-stack; servicecatalog/integ.product.encrypted.asset |
| app fails with the stock CFN backend too: «CannotFind» cannot find ~/cdktn/aws-cdk-seam/package | 3 | cloudformation/integ.core-custom-resources-node-18; cloudformation/integ.core-custom-resources-service-timeout |
| app fails with the stock CFN backend too: «StackAccountRegionNotSpecified» Cannot retrieve valu | 2 | ec2/integ.machine-image-cached; ssm/integ.value-from-lookup-with-default |
| app fails with the stock CFN backend too: «CannotFind» cannot find ~/cdktn/aws-cdk-seam/package | 2 | s3/integ.bucket-auto-delete-objects-mixin; s3/integ.bucket-auto-delete-objects |
| app fails with the stock CFN backend too: └─ CdkPipelineStepFunctionsActionStack (aws-cdk-lib.S | 1 | codepipeline-actions/integ.cross-account-pipeline-sfn-action |
| app fails with the stock CFN backend too: [aws-cdk-codepipeline-with-pipeline-triggers/codepipe | 1 | codepipeline-actions/integ.pipeline-with-pipeline-triggers |
| app fails with the stock CFN backend too: «CannotFind» cannot find ~/cdktn/aws-cdk-seam/package | 1 | ec2/integ.client-vpn-endpoint |
| app fails with the stock CFN backend too: «StackAccountRegionNotSpecified» Cannot retrieve valu | 1 | ec2/integ.import-default-vpc.lit |
| app fails with the stock CFN backend too: «PermissionsBoundaryContainsPseudoParameter» The perm | 1 | iam/integ.permissions-boundary |
| app fails with the stock CFN backend too: «StackAccountRegionNotSpecified» Cannot retrieve valu | 1 | kms/integ.key-from-lookup-dummy |
| app fails with the stock CFN backend too: «CommandExitedWithNonZeroStatus» bash exited with sta | 1 | lambda-nodejs/integ.specifycode |

### Ranked blockers (denominator: 135 baseline-OK apps that did not pass)

(a) first error, (b) appears anywhere (static scan of the stock templates plus every recorded error), (c) sole blocker (b-set has exactly this one). Ranked by (b). Individual missing types are in their own table.

| Blocker | Group | (a) first | (b) any | (c) sole | (c) sole, stack under test only |
|---|---|---|---|---|---|
| bridge: [cdktn-bridge] <path> is an <path> pipeline, which is not supported: it deploys each Stage's | bridge-refusal | 11 | 11 | 11 | 11 |
| UpdatePolicy |  | 0 | 9 | 2 | 2 |
| CreationPolicy.ResourceSignal | engine-unsupported | 7 | 7 | 0 | 0 |
| nested stacks | engine-unsupported | 2 | 7 | 2 | 2 |
| CreationPolicy |  | 0 | 7 | 0 | 0 |
| template section Transform |  | 0 | 5 | 0 | 0 |
| UpdatePolicy.AutoScalingRollingUpdate | engine-unsupported | 3 | 3 | 0 | 0 |
| resource/output Condition with deploy-time inputs | engine-unsupported | 3 | 3 | 0 | 0 |
| CfnInclude |  | 0 | 2 | 0 | 0 |
| bridge: [cdktn-bridge] <path> (MyLambdaExtensionAFA1476A): AWS::AppConfig::Extension (CcExtension) p | bridge-refusal | 1 | 1 | 1 | 1 |
| CloudAssemblyError: Unable to find artifact with id "aws-cdk-autoscaling-deletion-protection" | other | 1 | 1 | 0 | 0 |
| UpdatePolicy.AutoScalingInstanceRefresh | engine-unsupported | 1 | 1 | 0 | 0 |
| UpdatePolicy.CodeDeployLambdaAliasUpdate | engine-unsupported | 1 | 1 | 0 | 0 |
| bridge: [cdktn-bridge] <path> (JenkinsProviderJenkinsBuildProviderResourceD9231CAC): AWS::CodePipeli | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LTWithVolumeInitRate7F8BB1FD): AWS::EC2::LaunchTemplate (CcLaunchTemp | bridge-refusal | 1 | 1 | 1 | 1 |
| context lookup: vpc-provider:account=123456789012:filter.isDefault=true:region=us-east-1:returnA | missing-context | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (MyLambdaDirectS3ReadAD1E22A6): AWS::Lambda::Function (CcFunction) pro | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LogGroupLambdaAC756C5B): AWS::Logs::LogGroup (CcLogGroup) property Fi | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LogGroupF5B46931): AWS::Logs::LogGroup (CcLogGroup) property Deletion | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16 are not supported | bridge-refusal | 1 | 1 | 0 | 0 |
| context lookup: availability-zones:account=123456789012:region=us-east-1 | missing-context | 1 | 1 | 1 | 1 |
| CloudAssemblyError: Unable to find artifact with id "aws-cdk-s3-notifications-scoped-permissions" | other | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16,AWS::SecretsManager-2024-0 | bridge-refusal | 1 | 1 | 0 | 0 |
| intrinsic Fn::EachMemberIn | engine-unsupported | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] cdktn:awscc: Ref ${Token[Import-SSM-Parameter.StringParameter.Resource.Logica | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (StateMachineWithCMKEncryptionConfiguration10773462): AWS::StepFunctio | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (StateMachineWithCMKWithCWLEncryptionE07EB791): AWS::StepFunctions::St | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (Canary11957FE2): AWS::Synthetics::Canary (CcCanary) property KmsKeyAr | bridge-refusal | 1 | 1 | 1 | 1 |
| template section AWSTemplateFormatVersion | engine-unsupported | 1 | 1 | 0 | 0 |
| bridge: [cdktn-bridge] <path> (MyBucketF68F3FF0): AWS::S3::Bucket (CcBucket) property BogusProperty: | bridge-refusal | 1 | 1 | 1 | 1 |
| (any missing CFN type, 23 distinct) | cfn-type-missing | 79 | 79 | 65 | |

### CFN types absent from the bridge-data index (23 types; classes: absent-from-awscc 23 types/79 apps)

| CFN type | Class | awscc resource / nearest | Apps | First | Sole |
|---|---|---|---|---|---|
| AWS::AppSync::GraphQLSchema | absent-from-awscc | awscc_appsync_api, awscc_appsync_api_cache | 29 | 29 | 29 |
| AWS::BedrockAgentCore::GatewayTarget | absent-from-awscc | awscc_bedrockagentcore_api_key_credential_provider, awscc_bedrockagentcore_browser_custom | 9 | 9 | 8 |
| AWS::DocDB::DBCluster | absent-from-awscc | awscc_docdb_db_cluster_parameter_group, awscc_docdb_db_subnet_group | 9 | 9 | 1 |
| AWS::DocDB::DBInstance | absent-from-awscc | awscc_docdb_db_cluster_parameter_group, awscc_docdb_db_subnet_group | 8 | 0 | 0 |
| AWS::Elasticsearch::Domain | absent-from-awscc | awscc_amplify_domain, awscc_apigateway_domain_name | 6 | 6 | 6 |
| AWS::FSx::FileSystem | absent-from-awscc | awscc_efs_file_system, awscc_fsx_data_repository_association | 6 | 6 | 6 |
| AWS::IAM::AccessKey | absent-from-awscc | awscc_iam_group, awscc_iam_group_policy | 4 | 4 | 4 |
| AWS::Serverless::Application | absent-from-awscc | awscc_accountaccess_application, awscc_appconfig_application | 3 | 2 | 0 |
| AWS::EC2::VPNGatewayRoutePropagation | absent-from-awscc | awscc_ec2_application_status_check, awscc_ec2_capacity_manager_data_export | 3 | 3 | 3 |
| AWS::AppMesh::Mesh | absent-from-awscc | - | 2 | 2 | 0 |
| AWS::AppMesh::VirtualRouter | absent-from-awscc | - | 2 | 0 | 0 |
| AWS::AppMesh::Route | absent-from-awscc | awscc_apigatewayv2_route, awscc_apigatewayv2_route_response | 2 | 0 | 0 |
| AWS::AppMesh::VirtualNode | absent-from-awscc | - | 2 | 0 | 0 |
| AWS::AppMesh::VirtualGateway | absent-from-awscc | - | 2 | 0 | 0 |
| AWS::AppMesh::GatewayRoute | absent-from-awscc | awscc_apigateway_gateway_response, awscc_apigateway_request_validator | 2 | 0 | 0 |
| AWS::AppMesh::VirtualService | absent-from-awscc | - | 2 | 0 | 0 |
| AWS::Logs::Transformer | absent-from-awscc | awscc_b2bi_transformer, awscc_glue_ml_transform | 2 | 2 | 2 |
| AWS::SES::ReceiptRule | absent-from-awscc | awscc_ses_configuration_set, awscc_ses_configuration_set_event_destination | 2 | 2 | 2 |
| AWS::WAFv2::WebACL | absent-from-awscc | awscc_wafv2_ip_set, awscc_wafv2_logging_configuration | 1 | 1 | 1 |
| AWS::Pinpoint::App | absent-from-awscc | awscc_accountaccess_application, awscc_amplify_app | 1 | 1 | 1 |
| AWS::EC2::NetworkAclEntry | absent-from-awscc | awscc_ec2_application_status_check, awscc_ec2_capacity_manager_data_export | 1 | 1 | 1 |
| AWS::DataBrew::Recipe | absent-from-awscc | awscc_databrew_dataset, awscc_databrew_job | 1 | 1 | 1 |
| AWS::EMRContainers::VirtualCluster | absent-from-awscc | - | 1 | 1 | 0 |

### Bridge defects and other non-engine failures (every recorded error; group | normalised message)

| Group / message | Apps | First | Examples |
|---|---|---|---|
| bridge-refusal | bridge: [cdktn-bridge] <path> is an <path> pipeline, which is not supported: it deploys each Stage's stacks throu | 11 | 11 | pipelines/integ.newpipeline-reduce-stagerole-scope; pipelines/integ.newpipeline-single-publisher |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyLambdaExtensionAFA1476A): AWS::AppConfig::Extension (CcExtension) property Actio | 1 | 1 | appconfig/integ.extension |
| other | CloudAssemblyError: Unable to find artifact with id "aws-cdk-autoscaling-deletion-protection" | 1 | 1 | autoscaling/integ.asg-deletion-protection |
| bridge-refusal | bridge: [cdktn-bridge] <path> (JenkinsProviderJenkinsBuildProviderResourceD9231CAC): AWS::CodePipeline::CustomAct | 1 | 1 | codepipeline-actions/integ.pipeline-jenkins |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LTWithVolumeInitRate7F8BB1FD): AWS::EC2::LaunchTemplate (CcLaunchTemplate) propert | 1 | 1 | ec2/integ.launch-template-volume-initialization-ra |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyLambdaDirectS3ReadAD1E22A6): AWS::Lambda::Function (CcFunction) property FileSys | 1 | 1 | lambda/integ.lambda.s3files-filesystem |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LogGroupLambdaAC756C5B): AWS::Logs::LogGroup (CcLogGroup) property FieldIndexPolic | 1 | 1 | logs/integ.log-group |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LogGroupF5B46931): AWS::Logs::LogGroup (CcLogGroup) property DeletionProtectionEna | 1 | 1 | logs/integ.loggroup-deletionprotection |
| bridge-refusal | bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16 are not supported | 1 | 1 | rds/integ.serverless-cluster-secret-rotation-custo |
| other | CloudAssemblyError: Unable to find artifact with id "aws-cdk-s3-notifications-scoped-permissions" | 1 | 1 | s3/integ.bucket.notifications-scoped-permissions |
| bridge-refusal | bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16,AWS::SecretsManager-2024-09-16,AWS::Sec | 1 | 1 | secretsmanager/integ.hosted-rotation |
| bridge-refusal | bridge: [cdktn-bridge] cdktn:awscc: Ref ${Token[Import-SSM-Parameter.StringParameter.Resource.LogicalID.8]}: no s | 1 | 1 | ssm/integ.import-parameter |
| bridge-refusal | bridge: [cdktn-bridge] <path> (StateMachineWithCMKEncryptionConfiguration10773462): AWS::StepFunctions::StateMach | 1 | 1 | stepfunctions/integ.state-machine-and-activity-cmk |
| bridge-refusal | bridge: [cdktn-bridge] <path> (StateMachineWithCMKWithCWLEncryptionE07EB791): AWS::StepFunctions::StateMachine (C | 1 | 1 | stepfunctions/integ.state-machine-cmk-with-cwl-enc |
| bridge-refusal | bridge: [cdktn-bridge] <path> (Canary11957FE2): AWS::Synthetics::Canary (CcCanary) property KmsKeyArn: a CloudFor | 1 | 1 | synthetics/integ.canary-environment-variables-encr |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyBucketF68F3FF0): AWS::S3::Bucket (CcBucket) property BogusProperty: unknown prop | 1 | 1 | core/integ.cloudformation-validate-plugin |
| bridge-refusal | bridge: [cdktn-bridge] Fn::Split of an absent value (a flattened nested stack has no TemplateURL) | 1 | 1 | core/integ.nested-stack-suppress-template-indentat |

First-error groups: cfn-type-missing 79, bridge-refusal 25, engine-unsupported 20, validate-error 7, other 2, missing-context 2

Timings (ms per app, 2 synth passes + validate): {"appsMsTotal":10422629,"meanMs":6981,"p50":7171,"p95":9310,"p99":10943,"max":15865,"slowest":[["aws-codebuild__test__integ.project-standard-image",15865],["aws-codebuild__test__integ.project-fleet-attribute-based-compute",14382],["aws-codebuild__test__integ.project-fleet-custom-instance-type",13981],["aws-lambda-event-sources__test__integ.s3-onfailuire-destination",12549],["aws-ec2__test__integ.vpc-flow-logs",12485]]}
Other: {"firstErrorInAssertionStack":1,"failedAppsWithErrorInBothStackKinds":0,"failedAppsOnlyAssertionErrors":1,"failedAppsUncaughtErrors":47,"lossesInPassingApps":[["<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",230],["<x> Metadata.aws:cdk:do-not-refactor dropped",45],["<x> UpdatePolicy.<x> approximated: create_before_destroy + replace_triggered_by terraform_",28],["<x> UpdatePolicy.<x> absent or false: an <x> change upgrades the domain in place (<x> woul",20],["my<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",20],["<x> Metadata.guard dropped",11],["myapi<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",8],["myapi<x> Metadata.aws:cdk:do-not-refactor dropped",8],["Key961B73FD <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",5],["keyFEDD6EC0 <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",4]],"passingResourceTypes":276,"passingResources":25258,"passingDataSources":2174,"validateFailures":7}
