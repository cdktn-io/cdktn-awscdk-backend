### Denominators and pass rates

| Measure | Apps | % of all | % of baseline-OK |
|---|---|---|---|
| all integ apps | 1517 | 100.0% | 100.5% |
| stock CFN synth OK (baseline) | 1510 | 99.5% | 100.0% |
| bridge synth OK | 1387 | 91.4% | 91.9% |
| whole app passes (synth + validate) | 1383 | 91.2% | 91.6% |
| passes if the DeployAssert stack is ignored | 1384 | 91.2% | 91.7% |

Outcomes: pass 1383, synth-fail 123, baseline-failure 7, validate-fail 4; indeterminate (assertion-stack construct-time error): 0

### Per module (top 30 by app count)

| Module | Apps | Baseline OK | Pass | Pass (ignore assertion) | Pass % of all | Pass % of baseline-OK |
|---|---|---|---|---|---|---|
| aws-stepfunctions-tasks | 87 | 87 | 85 | 85 | 98% | 98% |
| aws-ec2 | 77 | 76 | 67 | 67 | 87% | 88% |
| aws-ecs | 77 | 77 | 77 | 77 | 100% | 100% |
| aws-rds | 62 | 62 | 57 | 57 | 92% | 92% |
| aws-lambda | 56 | 56 | 53 | 53 | 95% | 95% |
| aws-codepipeline-actions | 45 | 45 | 44 | 44 | 98% | 98% |
| aws-ecs-patterns | 45 | 45 | 45 | 45 | 100% | 100% |
| aws-apigateway | 44 | 44 | 44 | 44 | 100% | 100% |
| aws-appsync | 43 | 43 | 14 | 14 | 33% | 33% |
| aws-codebuild | 41 | 41 | 41 | 41 | 100% | 100% |
| aws-cloudfront | 40 | 40 | 39 | 39 | 98% | 98% |
| aws-bedrockagentcore | 35 | 35 | 34 | 34 | 97% | 97% |
| aws-elasticloadbalancingv2 | 35 | 35 | 35 | 35 | 100% | 100% |
| aws-dynamodb | 34 | 34 | 32 | 32 | 94% | 94% |
| aws-s3 | 34 | 32 | 31 | 31 | 91% | 97% |
| aws-stepfunctions | 34 | 34 | 32 | 32 | 94% | 94% |
| aws-eks | 33 | 33 | 33 | 33 | 100% | 100% |
| aws-cognito | 29 | 29 | 28 | 28 | 97% | 97% |
| aws-iam | 27 | 27 | 24 | 24 | 89% | 89% |
| aws-s3-deployment | 27 | 27 | 27 | 27 | 100% | 100% |
| aws-lambda-event-sources | 26 | 26 | 26 | 26 | 100% | 100% |
| aws-events-targets | 24 | 24 | 23 | 23 | 96% | 96% |
| aws-autoscaling | 23 | 23 | 22 | 22 | 96% | 96% |
| aws-cloudfront-origins | 23 | 23 | 23 | 23 | 100% | 100% |
| aws-cloudwatch | 23 | 23 | 23 | 23 | 100% | 100% |
| custom-resources | 23 | 23 | 22 | 22 | 96% | 96% |
| aws-eks-v2 | 22 | 22 | 22 | 22 | 100% | 100% |
| core | 21 | 21 | 18 | 19 | 86% | 86% |
| aws-logs | 20 | 20 | 17 | 17 | 85% | 85% |
| aws-opensearchservice | 20 | 20 | 20 | 20 | 100% | 100% |

### Baseline (stock CFN) failures

| Reason | Apps | Examples |
|---|---|---|
| app fails with the stock CFN backend too: «CannotFind» cannot find ~/cdktn/wt-aws-cdk-seam-278/ | 6 | cloudformation/integ.core-custom-resources-node-18; cloudformation/integ.core-custom-resources-service-timeout |
| app fails with the stock CFN backend too: «CommandExitedWithNonZeroStatus» bash exited with sta | 1 | lambda-nodejs/integ.specifycode |

### Ranked blockers (denominator: 127 baseline-OK apps that did not pass)

(a) first error, (b) appears anywhere (static scan of the stock templates plus every recorded error), (c) sole blocker (b-set has exactly this one). Ranked by (b). Individual missing types are in their own table.

| Blocker | Group | (a) first | (b) any | (c) sole | (c) sole, stack under test only |
|---|---|---|---|---|---|
| bridge: [cdktn-bridge] <path> is an <path> pipeline, which is not supported: it deploys each Stage's | bridge-refusal | 12 | 12 | 12 | 12 |
| nested stacks | engine-unsupported | 3 | 8 | 3 | 3 |
| template section Transform |  | 0 | 5 | 0 | 0 |
| resource/output Condition with deploy-time inputs | engine-unsupported | 3 | 3 | 0 | 0 |
| UpdatePolicy |  | 0 | 3 | 0 | 0 |
| Docker image asset |  | 0 | 3 | 0 | 0 |
| CfnInclude |  | 0 | 2 | 0 | 0 |
| bridge: [cdktn-bridge] <path> (MyLambdaExtensionAFA1476A): AWS::AppConfig::Extension (CcExtension) p | bridge-refusal | 1 | 1 | 1 | 1 |
| CloudAssemblyError: Unable to find artifact with id "aws-cdk-autoscaling-deletion-protection" | other | 1 | 1 | 0 | 0 |
| bridge: [cdktn-bridge] <path> (TestRuntime65042BB5): AWS::BedrockAgentCore::Runtime (CcRuntime) prop | bridge-refusal | 1 | 1 | 0 | 0 |
| UpdatePolicy.CodeDeployLambdaAliasUpdate | engine-unsupported | 1 | 1 | 0 | 0 |
| bridge: [cdktn-bridge] <path> (JenkinsProviderJenkinsBuildProviderResourceD9231CAC): AWS::CodePipeli | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LTWithVolumeInitRate7F8BB1FD): AWS::EC2::LaunchTemplate (CcLaunchTemp | bridge-refusal | 1 | 1 | 1 | 1 |
| context lookup: ssm:account=12345678:parameterName=/aws/service/ami-amazon-linux-latest/al2023-a | missing-context | 1 | 1 | 1 | 1 |
| context lookup: availability-zones:account=12345678:region=test-region | missing-context | 1 | 1 | 1 | 1 |
| context lookup: cc-api-provider:account=12345678:expectedMatchCount=exactly-one:propertiesToRetu | missing-context | 1 | 1 | 1 | 1 |
| context lookup: vpc-provider:account=123456789012:filter.isDefault=true:region=us-east-1:returnA | missing-context | 1 | 1 | 1 | 1 |
| context lookup: cc-api-provider:account=12345678:exactIdentifier=my-repo:propertiesToReturn.0=Ar | missing-context | 1 | 1 | 1 | 1 |
| context lookup: cc-api-provider:account=12345678:exactIdentifier=MyLookupTestRole:propertiesToRe | missing-context | 1 | 1 | 1 | 1 |
| context lookup: key-provider:account=12345678:aliasName=alias/foo:region=test-region | missing-context | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (Function76856677): AWS::Lambda::Function (CcFunction) property Accele | bridge-refusal | 1 | 1 | 0 | 0 |
| bridge: [cdktn-bridge] <path> (MyLambdaDirectS3ReadAD1E22A6): AWS::Lambda::Function (CcFunction) pro | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LogGroupLambdaAC756C5B): AWS::Logs::LogGroup (CcLogGroup) property Fi | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LogGroupF5B46931): AWS::Logs::LogGroup (CcLogGroup) property Deletion | bridge-refusal | 1 | 1 | 1 | 1 |
| context lookup: cc-api-provider:account=12345678:exactIdentifier=test-cluster-lookup:propertiesT | missing-context | 1 | 1 | 1 | 1 |
| context lookup: cc-api-provider:account=12345678:exactIdentifier=test-instance-lookup:properties | missing-context | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16 are not supported | bridge-refusal | 1 | 1 | 0 | 0 |
| context lookup: availability-zones:account=12345678:region=us-east-1 | missing-context | 1 | 1 | 1 | 1 |
| CloudAssemblyError: Unable to find artifact with id "aws-cdk-s3-notifications-scoped-permissions" | other | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16,AWS::SecretsManager-2024-0 | bridge-refusal | 1 | 1 | 0 | 0 |
| (any missing CFN type, 23 distinct) | cfn-type-missing | 70 | 70 | 63 | |

### CFN types absent from the bridge-data index (23 types; classes: absent-from-awscc 23 types/70 apps)

| CFN type | Class | awscc resource / nearest | Apps | First | Sole |
|---|---|---|---|---|---|
| AWS::AppSync::GraphQLSchema | absent-from-awscc | awscc_appsync_api, awscc_appsync_api_cache | 30 | 30 | 30 |
| AWS::DocDB::DBCluster | absent-from-awscc | awscc_docdb_db_cluster_parameter_group, awscc_docdb_db_subnet_group | 9 | 9 | 8 |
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
| AWS::WAFv2::WebACL | absent-from-awscc | awscc_wafv2_ip_set, awscc_wafv2_logging_configuration | 2 | 2 | 2 |
| AWS::Pinpoint::App | absent-from-awscc | awscc_accountaccess_application, awscc_amplify_app | 1 | 1 | 1 |
| AWS::EC2::NetworkAclEntry | absent-from-awscc | awscc_ec2_application_status_check, awscc_ec2_capacity_manager_data_export | 1 | 1 | 1 |
| AWS::EMR::Cluster | absent-from-awscc | awscc_cloudhsm_cluster, awscc_dax_cluster | 1 | 1 | 1 |
| AWS::Lambda::Runtime | absent-from-awscc | awscc_bedrockagentcore_runtime, awscc_bedrockagentcore_runtime_endpoint | 1 | 1 | 0 |
| AWS::Lambda::RuntimeVersion | absent-from-awscc | awscc_lambda_alias, awscc_lambda_capacity_provider | 1 | 0 | 0 |
| AWS::Lambda::RuntimeAlias | absent-from-awscc | awscc_lambda_alias, awscc_lambda_capacity_provider | 1 | 0 | 0 |
| AWS::DataBrew::Recipe | absent-from-awscc | awscc_databrew_dataset, awscc_databrew_job | 1 | 1 | 1 |
| AWS::EMRContainers::VirtualCluster | absent-from-awscc | - | 1 | 1 | 0 |

### Bridge defects and other non-engine failures (every recorded error; group | normalised message)

| Group / message | Apps | First | Examples |
|---|---|---|---|
| bridge-refusal | bridge: [cdktn-bridge] <path> is an <path> pipeline, which is not supported: it deploys each Stage's stacks throu | 12 | 12 | pipelines/integ.cross-account-pipeline-action; pipelines/integ.newpipeline-reduce-stagerole-scope |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyLambdaExtensionAFA1476A): AWS::AppConfig::Extension (CcExtension) property Actio | 1 | 1 | appconfig/integ.extension |
| other | CloudAssemblyError: Unable to find artifact with id "aws-cdk-autoscaling-deletion-protection" | 1 | 1 | autoscaling/integ.asg-deletion-protection |
| bridge-refusal | bridge: [cdktn-bridge] <path> (TestRuntime65042BB5): AWS::BedrockAgentCore::Runtime (CcRuntime) property HooksCon | 1 | 1 | bedrockagentcore/agentcore__runtime__integ.runtime |
| bridge-refusal | bridge: [cdktn-bridge] <path> (JenkinsProviderJenkinsBuildProviderResourceD9231CAC): AWS::CodePipeline::CustomAct | 1 | 1 | codepipeline-actions/integ.pipeline-jenkins |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LTWithVolumeInitRate7F8BB1FD): AWS::EC2::LaunchTemplate (CcLaunchTemplate) propert | 1 | 1 | ec2/integ.launch-template-volume-initialization-ra |
| bridge-refusal | bridge: [cdktn-bridge] <path> (Function76856677): AWS::Lambda::Function (CcFunction) property AcceleratorConfig:  | 1 | 1 | lambda/integ.function.accelerator |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyLambdaDirectS3ReadAD1E22A6): AWS::Lambda::Function (CcFunction) property FileSys | 1 | 1 | lambda/integ.lambda.s3files-filesystem |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LogGroupLambdaAC756C5B): AWS::Logs::LogGroup (CcLogGroup) property FieldIndexPolic | 1 | 1 | logs/integ.log-group |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LogGroupF5B46931): AWS::Logs::LogGroup (CcLogGroup) property DeletionProtectionEna | 1 | 1 | logs/integ.loggroup-deletionprotection |
| bridge-refusal | bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16 are not supported | 1 | 1 | rds/integ.serverless-cluster-secret-rotation-custo |
| other | CloudAssemblyError: Unable to find artifact with id "aws-cdk-s3-notifications-scoped-permissions" | 1 | 1 | s3/integ.bucket.notifications-scoped-permissions |
| bridge-refusal | bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16,AWS::SecretsManager-2024-09-16,AWS::Sec | 1 | 1 | secretsmanager/integ.hosted-rotation |
| bridge-refusal | bridge: [cdktn-bridge] <path> (SigningProfileWithName6D0F168B): AWS::Signer::SigningProfile (CcSigningProfile) pr | 1 | 1 | signer__integ.signing-profile |
| bridge-refusal | bridge: [cdktn-bridge] cdktn:awscc: Ref ${Token[Import-SSM-Parameter.StringParameter.Resource.LogicalID.15]}: no  | 1 | 1 | ssm/integ.import-parameter |
| bridge-refusal | bridge: [cdktn-bridge] <path> (StateMachineWithCMKEncryptionConfiguration10773462): AWS::StepFunctions::StateMach | 1 | 1 | stepfunctions/integ.state-machine-and-activity-cmk |
| bridge-refusal | bridge: [cdktn-bridge] <path> (StateMachineWithCMKWithCWLEncryptionE07EB791): AWS::StepFunctions::StateMachine (C | 1 | 1 | stepfunctions/integ.state-machine-cmk-with-cwl-enc |
| bridge-refusal | bridge: [cdktn-bridge] <path> (Canary11957FE2): AWS::Synthetics::Canary (CcCanary) property KmsKeyArn: a CloudFor | 1 | 1 | synthetics/integ.canary-environment-variables-encr |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyBucketF68F3FF0): AWS::S3::Bucket (CcBucket) property BogusProperty: unknown prop | 1 | 1 | core/integ.cloudformation-validate-plugin |
| bridge-refusal | bridge: [cdktn-bridge] Fn::Split of an absent value (a flattened nested stack has no TemplateURL) | 1 | 1 | core/integ.nested-stack-suppress-template-indentat |

First-error groups: cfn-type-missing 70, bridge-refusal 29, engine-unsupported 11, missing-context 11, validate-error 4, other 2

Timings (ms per app, 2 synth passes + validate): {"appsMsTotal":9318528,"meanMs":6143,"p50":5898,"p95":10247,"p99":13005,"max":17738,"slowest":[["aws-codebuild__test__integ.project-standard-image",17738],["aws-stepfunctions-tasks__test__bedrock__integ.create-model-customization-job",16665],["aws-stepfunctions-tasks__test__batch__integ.submit-job-queue-jsonpath",16417],["aws-stepfunctions-tasks__test__bedrock__integ.invoke-model-guardrail-trace",15414],["aws-stepfunctions-tasks__test__eks__integ.call",15029]]}
Other: {"firstErrorInAssertionStack":1,"failedAppsWithErrorInBothStackKinds":0,"failedAppsOnlyAssertionErrors":1,"failedAppsUncaughtErrors":46,"lossesInPassingApps":[["<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",287],["<x> Metadata.aws:cdk:do-not-refactor dropped",48],["<x> UpdatePolicy.<x> approximated: create_before_destroy + replace_triggered_by terraform_",29],["my<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",22],["<x> UpdatePolicy.<x> absent or false: an <x> change upgrades the domain in place (<x> woul",20],["<x> Metadata.guard dropped",11],["myapi<x> Metadata.aws:cdk:do-not-refactor dropped",8],["myapi<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",6],["Key961B73FD <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",6],["<x> <x>.<x> approximated: cfncompat_wait_condition.<x>_Signal waits for cfn-signal at the ",6]],"passingResourceTypes":298,"passingResources":28112,"passingDataSources":2286,"validateFailures":4}
