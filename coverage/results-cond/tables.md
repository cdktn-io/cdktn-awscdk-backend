### Denominators and pass rates

| Measure | Apps | % of all | % of baseline-OK |
|---|---|---|---|
| all integ apps | 1493 | 100.0% | 103.5% |
| stock CFN synth OK (baseline) | 1443 | 96.7% | 100.0% |
| bridge synth OK | 760 | 50.9% | 52.7% |
| whole app passes (synth + validate) | 756 | 50.6% | 52.4% |
| passes if the DeployAssert stack is ignored | 756 | 50.6% | 52.4% |

Outcomes: pass 756, synth-fail 683, baseline-failure 50, validate-fail 4; indeterminate (assertion-stack construct-time error): 4

### Per module (top 30 by app count)

| Module | Apps | Baseline OK | Pass | Pass (ignore assertion) | Pass % of all | Pass % of baseline-OK |
|---|---|---|---|---|---|---|
| aws-stepfunctions-tasks | 87 | 87 | 43 | 43 | 49% | 49% |
| aws-ecs | 77 | 77 | 39 | 39 | 51% | 51% |
| aws-ec2 | 76 | 70 | 49 | 49 | 64% | 70% |
| aws-rds | 61 | 59 | 51 | 51 | 84% | 86% |
| aws-lambda | 47 | 47 | 34 | 34 | 72% | 72% |
| aws-codepipeline-actions | 45 | 42 | 19 | 19 | 42% | 45% |
| aws-ecs-patterns | 45 | 43 | 20 | 20 | 44% | 47% |
| aws-apigateway | 43 | 42 | 28 | 28 | 65% | 67% |
| aws-appsync | 43 | 42 | 1 | 1 | 2% | 2% |
| aws-codebuild | 41 | 41 | 0 | 0 | 0% | 0% |
| aws-cloudfront | 40 | 39 | 7 | 7 | 18% | 18% |
| aws-dynamodb | 34 | 34 | 29 | 29 | 85% | 85% |
| aws-elasticloadbalancingv2 | 34 | 31 | 24 | 24 | 71% | 77% |
| aws-s3 | 34 | 31 | 24 | 24 | 71% | 77% |
| aws-stepfunctions | 34 | 34 | 10 | 10 | 29% | 29% |
| aws-bedrockagentcore | 33 | 33 | 10 | 10 | 30% | 30% |
| aws-eks | 32 | 32 | 0 | 0 | 0% | 0% |
| aws-cognito | 29 | 28 | 0 | 0 | 0% | 0% |
| aws-s3-deployment | 27 | 27 | 14 | 14 | 52% | 52% |
| aws-iam | 25 | 22 | 18 | 18 | 72% | 82% |
| aws-lambda-event-sources | 25 | 25 | 23 | 23 | 92% | 92% |
| aws-events-targets | 24 | 24 | 14 | 14 | 58% | 58% |
| aws-autoscaling | 23 | 23 | 0 | 0 | 0% | 0% |
| aws-cloudfront-origins | 23 | 23 | 0 | 0 | 0% | 0% |
| custom-resources | 23 | 23 | 16 | 16 | 70% | 70% |
| aws-eks-v2 | 22 | 22 | 12 | 12 | 55% | 55% |
| aws-cloudwatch | 21 | 21 | 20 | 20 | 95% | 95% |
| aws-opensearchservice | 20 | 20 | 14 | 14 | 70% | 70% |
| aws-logs | 19 | 19 | 13 | 13 | 68% | 68% |
| core | 19 | 19 | 8 | 8 | 42% | 42% |

### Baseline (stock CFN) failures

| Reason | Apps | Examples |
|---|---|---|
| app needs user-provided env var/resource (stock CFN synth fails too) | 21 | apigateway/integ.domain-name; apigatewayv2/http/integ.api-domain-name |
| app fails with the stock CFN backend too: «StackAccountRegionNotSpecified» Cannot retrieve valu | 5 | ec2/integ.prefix-list-lookup; ecr/integ.repository-lookup |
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
| app fails with the stock CFN backend too: «CommandExitedWithNonZeroStatus» bash exited with sta | 1 | lambda-nodejs/integ.specifycode |

### Ranked blockers (denominator: 687 baseline-OK apps that did not pass)

(a) first error, (b) appears anywhere (static scan of the stock templates plus every recorded error), (c) sole blocker (b-set has exactly this one). Ranked by (b). Individual missing types are in their own table.

| Blocker | Group | (a) first | (b) any | (c) sole | (c) sole, stack under test only |
|---|---|---|---|---|---|
| cross-stack reference (Output Export / Fn::ImportValue) | engine-unsupported | 234 | 298 | 228 | 228 |
| UpdatePolicy | engine-unsupported | 70 | 80 | 67 | 67 |
| nested stacks | engine-unsupported | 51 | 60 | 18 | 18 |
| Docker image asset | asset-docker-image | 46 | 48 | 30 | 30 |
| CreationPolicy | engine-unsupported | 7 | 7 | 4 | 4 |
| cross-region reference (Fn::GetStackOutput) | engine-unsupported | 4 | 6 | 4 | 4 |
| template section Transform |  | 0 | 5 | 0 | 0 |
| CfnInclude |  | 0 | 4 | 1 | 1 |
| «GivenStageConstruct» The given Stage construct ('PipelineStack/Beta') should contain at least one S | other | 3 | 3 | 0 | 0 |
| resource/output Condition with deploy-time inputs |  | 0 | 3 | 0 | 0 |
| bridge: [cdktn-bridge] <path> (MyLambdaExtensionAFA1476A): AWS::AppConfig::Extension (CcExtension) p | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (JenkinsProviderJenkinsBuildProviderResourceD9231CAC): AWS::CodePipeli | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LTWithVolumeInitRate7F8BB1FD): AWS::EC2::LaunchTemplate (CcLaunchTemp | bridge-refusal | 1 | 1 | 1 | 1 |
| context lookup: vpc-provider:account=123456789012:filter.isDefault=true:region=us-east-1:returnA | missing-context | 1 | 1 | 1 | 1 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.184]}:aud" is used as the key i | other | 1 | 1 | 1 | 1 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.209]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.179]}:aud" is used as the key i | other | 1 | 1 | 1 | 1 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.187]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.195]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.171]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "aws:PrincipalTag/${Token[TOKEN.10]}" is used  | other | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (MyLambdaDirectS3ReadAD1E22A6): AWS::Lambda::Function (CcFunction) pro | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LogGroupLambdaAC756C5B): AWS::Logs::LogGroup (CcLogGroup) property Fi | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LogGroupF5B46931): AWS::Logs::LogGroup (CcLogGroup) property Deletion | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16 are not supported | bridge-refusal | 1 | 1 | 0 | 0 |
| context lookup: availability-zones:account=123456789012:region=us-east-1 | missing-context | 1 | 1 | 1 | 1 |
| CloudAssemblyError: Unable to find artifact with id "aws-cdk-s3-notifications-scoped-permissions" | other | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16,AWS::SecretsManager-2024-0 | bridge-refusal | 1 | 1 | 0 | 0 |
| intrinsic Fn::EachMemberIn | engine-unsupported | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] cdktn:awscc: Ref ${Token[Import-SSM-Parameter.StringParameter.Resource.Logica | bridge-refusal | 1 | 1 | 1 | 1 |
| (any missing CFN type, 27 distinct) | cfn-type-missing | 238 | 279 | 171 | |

### CFN types absent from the bridge-data index (27 types; classes: absent-from-awscc 27 types/279 apps)

| CFN type | Class | awscc resource / nearest | Apps | First | Sole |
|---|---|---|---|---|---|
| AWS::CodeBuild::Project | absent-from-awscc | awscc_bedrock_data_automation_project, awscc_bedrockmantle_project | 73 | 59 | 43 |
| AWS::CloudFront::Distribution | absent-from-awscc | awscc_cloudfront_cache_policy, awscc_cloudfront_cloudfront_origin_access_identity | 54 | 53 | 40 |
| AWS::Cognito::UserPool | absent-from-awscc | awscc_cognito_identity_pool, awscc_cognito_identity_pool_principal_tag | 51 | 50 | 35 |
| AWS::EKS::Nodegroup | absent-from-awscc | awscc_eks_access_entry, awscc_eks_addon | 35 | 7 | 2 |
| AWS::AppSync::GraphQLSchema | absent-from-awscc | awscc_appsync_api, awscc_appsync_api_cache | 29 | 26 | 23 |
| AWS::BedrockAgentCore::GatewayTarget | absent-from-awscc | awscc_bedrockagentcore_api_key_credential_provider, awscc_bedrockagentcore_browser_custom | 9 | 2 | 2 |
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
| AWS::WAFv2::WebACL | absent-from-awscc | awscc_wafv2_ip_set, awscc_wafv2_logging_configuration | 1 | 1 | 0 |
| AWS::Pinpoint::App | absent-from-awscc | awscc_accountaccess_application, awscc_amplify_app | 1 | 1 | 0 |
| AWS::EC2::NetworkAclEntry | absent-from-awscc | awscc_ec2_application_status_check, awscc_ec2_capacity_manager_data_export | 1 | 1 | 1 |
| AWS::DataBrew::Recipe | absent-from-awscc | awscc_databrew_dataset, awscc_databrew_job | 1 | 1 | 1 |
| AWS::EMRContainers::VirtualCluster | absent-from-awscc | - | 1 | 1 | 0 |

### Bridge defects and other non-engine failures (every recorded error; group | normalised message)

| Group / message | Apps | First | Examples |
|---|---|---|---|
| other | «GivenStageConstruct» The given Stage construct ('PipelineStack/Beta') should contain at least one Stack | 3 | 3 | pipelines/integ.newpipeline-with-codestar-connecti; pipelines/integ.newpipeline-with-vpc |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyLambdaExtensionAFA1476A): AWS::AppConfig::Extension (CcExtension) property Actio | 1 | 1 | appconfig/integ.extension |
| bridge-refusal | bridge: [cdktn-bridge] <path> (JenkinsProviderJenkinsBuildProviderResourceD9231CAC): AWS::CodePipeline::CustomAct | 1 | 1 | codepipeline-actions/integ.pipeline-jenkins |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LTWithVolumeInitRate7F8BB1FD): AWS::EC2::LaunchTemplate (CcLaunchTemplate) propert | 1 | 1 | ec2/integ.launch-template-volume-initialization-ra |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.184]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.alb-controller |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.209]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.eks-cluster-imported |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.179]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.eks-cluster-native-oidc |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.187]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.eks-cluster-removal-policy |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.195]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.eks-helm-asset |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.397]}:aud" is used as the key in a map so | 1 | 0 | eks-v2/integ.eks-helm-asset |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.171]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.eks-inference-nodegroup |
| other | Resolution error: Resolution error: Resolution error: "aws:PrincipalTag/${Token[TOKEN.10]}" is used as the key | 1 | 1 | iam/integ.condition-with-ref |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyLambdaDirectS3ReadAD1E22A6): AWS::Lambda::Function (CcFunction) property FileSys | 1 | 1 | lambda/integ.lambda.s3files-filesystem |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LogGroupLambdaAC756C5B): AWS::Logs::LogGroup (CcLogGroup) property FieldIndexPolic | 1 | 1 | logs/integ.log-group |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LogGroupF5B46931): AWS::Logs::LogGroup (CcLogGroup) property DeletionProtectionEna | 1 | 1 | logs/integ.loggroup-deletionprotection |
| bridge-refusal | bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16 are not supported | 1 | 1 | rds/integ.serverless-cluster-secret-rotation-custo |
| other | CloudAssemblyError: Unable to find artifact with id "aws-cdk-s3-notifications-scoped-permissions" | 1 | 1 | s3/integ.bucket.notifications-scoped-permissions |
| bridge-refusal | bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16,AWS::SecretsManager-2024-09-16,AWS::Sec | 1 | 1 | secretsmanager/integ.hosted-rotation |
| bridge-refusal | bridge: [cdktn-bridge] cdktn:awscc: Ref ${Token[Import-SSM-Parameter.StringParameter.Resource.LogicalID.13]}: no  | 1 | 1 | ssm/integ.import-parameter |
| bridge-refusal | bridge: [cdktn-bridge] <path> (StateMachineWithCMKEncryptionConfiguration10773462): AWS::StepFunctions::StateMach | 1 | 1 | stepfunctions/integ.state-machine-and-activity-cmk |
| bridge-refusal | bridge: [cdktn-bridge] <path> (StateMachineWithCMKWithCWLEncryptionE07EB791): AWS::StepFunctions::StateMachine (C | 1 | 1 | stepfunctions/integ.state-machine-cmk-with-cwl-enc |
| bridge-refusal | bridge: [cdktn-bridge] <path> (Canary11957FE2): AWS::Synthetics::Canary (CcCanary) property KmsKeyArn: a CloudFor | 1 | 1 | synthetics/integ.canary-environment-variables-encr |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyBucketF68F3FF0): AWS::S3::Bucket (CcBucket) property BogusProperty: unknown prop | 1 | 1 | core/integ.cloudformation-validate-plugin |
| other | «NoCfnExecutionRoleForCrossAccountRefs» Stack "CrossAccountMultiConsumerOne" cannot reference {CrossAccountMul | 1 | 1 | core/integ.cross-account-references-multi-consumer |
| other | «GivenStageConstruct» The given Stage construct ('CdkPipelineInvestigationStack/Prod') should contain at least | 1 | 1 | pipelines/integ.newpipeline-reduce-stagerole-scope |

First-error groups: engine-unsupported 368, cfn-type-missing 238, asset-docker-image 46, other 16, bridge-refusal 13, validate-error 4, missing-context 2

Timings (ms per app, 2 synth passes + validate): {"appsMsTotal":9075182,"meanMs":6078,"p50":6276,"p95":8754,"p99":10201,"max":44812,"slowest":[["aws-lambda-nodejs__test__integ.latest",44812],["aws-eks-v2__test__integ.eks-auto",12550],["custom-resources__test__aws-custom-resource__integ.cross-account-assumeRole",11669],["aws-route53__test__integ.cross-account-zone-delegation",11337],["aws-logs__test__integ.log-retention-retries",11334]]}
Other: {"firstErrorInAssertionStack":4,"failedAppsWithErrorInBothStackKinds":214,"failedAppsOnlyAssertionErrors":0,"failedAppsUncaughtErrors":273,"lossesInPassingApps":[["<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",127],["<x> Metadata.aws:cdk:do-not-refactor dropped",19],["my<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",12],["myapi<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",7],["myapi<x> Metadata.aws:cdk:do-not-refactor dropped",7],["Key961B73FD <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",4],["keyFEDD6EC0 <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",3],["S509448A1 <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",3],["Q63C6E3AB <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",3],["corsapitest<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",2]],"passingResourceTypes":225,"passingResources":11078,"passingDataSources":828,"validateFailures":4}
