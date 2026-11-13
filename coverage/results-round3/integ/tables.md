### Denominators and pass rates

| Measure | Apps | % of all | % of baseline-OK |
|---|---|---|---|
| all integ apps | 1493 | 100.0% | 100.5% |
| stock CFN synth OK (baseline) | 1486 | 99.5% | 100.0% |
| bridge synth OK | 1341 | 89.8% | 90.2% |
| whole app passes (synth + validate) | 1332 | 89.2% | 89.6% |
| passes if the DeployAssert stack is ignored | 1333 | 89.3% | 89.7% |

Outcomes: pass 1332, synth-fail 145, validate-fail 9, baseline-failure 7; indeterminate (assertion-stack construct-time error): 0

### Per module (top 30 by app count)

| Module | Apps | Baseline OK | Pass | Pass (ignore assertion) | Pass % of all | Pass % of baseline-OK |
|---|---|---|---|---|---|---|
| aws-stepfunctions-tasks | 87 | 87 | 85 | 85 | 98% | 98% |
| aws-ecs | 77 | 77 | 76 | 76 | 99% | 99% |
| aws-ec2 | 76 | 75 | 60 | 60 | 79% | 80% |
| aws-rds | 61 | 61 | 56 | 56 | 92% | 92% |
| aws-lambda | 47 | 47 | 46 | 46 | 98% | 98% |
| aws-codepipeline-actions | 45 | 45 | 44 | 44 | 98% | 98% |
| aws-ecs-patterns | 45 | 45 | 45 | 45 | 100% | 100% |
| aws-apigateway | 43 | 43 | 43 | 43 | 100% | 100% |
| aws-appsync | 43 | 43 | 14 | 14 | 33% | 33% |
| aws-codebuild | 41 | 41 | 41 | 41 | 100% | 100% |
| aws-cloudfront | 40 | 40 | 39 | 39 | 98% | 98% |
| aws-dynamodb | 34 | 34 | 32 | 32 | 94% | 94% |
| aws-elasticloadbalancingv2 | 34 | 34 | 32 | 32 | 94% | 94% |
| aws-s3 | 34 | 32 | 31 | 31 | 91% | 97% |
| aws-stepfunctions | 34 | 34 | 32 | 32 | 94% | 94% |
| aws-bedrockagentcore | 33 | 33 | 24 | 24 | 73% | 73% |
| aws-eks | 32 | 32 | 32 | 32 | 100% | 100% |
| aws-cognito | 29 | 29 | 28 | 28 | 97% | 97% |
| aws-s3-deployment | 27 | 27 | 27 | 27 | 100% | 100% |
| aws-iam | 25 | 25 | 22 | 22 | 88% | 88% |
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
| app fails with the stock CFN backend too: «CannotFind» cannot find ~/cdktn/aws-cdk-seam/package | 3 | cloudformation/integ.core-custom-resources-node-18; cloudformation/integ.core-custom-resources-service-timeout |
| app fails with the stock CFN backend too: «CannotFind» cannot find ~/cdktn/aws-cdk-seam/package | 2 | s3/integ.bucket-auto-delete-objects-mixin; s3/integ.bucket-auto-delete-objects |
| app fails with the stock CFN backend too: «CannotFind» cannot find ~/cdktn/aws-cdk-seam/package | 1 | ec2/integ.client-vpn-endpoint |
| app fails with the stock CFN backend too: «CommandExitedWithNonZeroStatus» bash exited with sta | 1 | lambda-nodejs/integ.specifycode |

### Ranked blockers (denominator: 154 baseline-OK apps that did not pass)

(a) first error, (b) appears anywhere (static scan of the stock templates plus every recorded error), (c) sole blocker (b-set has exactly this one). Ranked by (b). Individual missing types are in their own table.

| Blocker | Group | (a) first | (b) any | (c) sole | (c) sole, stack under test only |
|---|---|---|---|---|---|
| bridge: [cdktn-bridge] <path> is an <path> pipeline, which is not supported: it deploys each Stage's | bridge-refusal | 12 | 12 | 12 | 12 |
| UpdatePolicy |  | 0 | 9 | 2 | 2 |
| nested stacks | engine-unsupported | 3 | 8 | 3 | 3 |
| CreationPolicy.ResourceSignal | engine-unsupported | 7 | 7 | 0 | 0 |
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
| context lookup: ssm:account=12345678:parameterName=/aws/service/ami-amazon-linux-latest/al2023-a | missing-context | 1 | 1 | 1 | 1 |
| context lookup: availability-zones:account=12345678:region=test-region | missing-context | 1 | 1 | 1 | 1 |
| context lookup: cc-api-provider:account=12345678:expectedMatchCount=exactly-one:propertiesToRetu | missing-context | 1 | 1 | 1 | 1 |
| context lookup: vpc-provider:account=123456789012:filter.isDefault=true:region=us-east-1:returnA | missing-context | 1 | 1 | 1 | 1 |
| context lookup: cc-api-provider:account=12345678:exactIdentifier=my-repo:propertiesToReturn.0=Ar | missing-context | 1 | 1 | 1 | 1 |
| context lookup: cc-api-provider:account=12345678:exactIdentifier=MyLookupTestRole:propertiesToRe | missing-context | 1 | 1 | 1 | 1 |
| context lookup: key-provider:account=12345678:aliasName=alias/foo:region=test-region | missing-context | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (MyLambdaDirectS3ReadAD1E22A6): AWS::Lambda::Function (CcFunction) pro | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LogGroupLambdaAC756C5B): AWS::Logs::LogGroup (CcLogGroup) property Fi | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LogGroupF5B46931): AWS::Logs::LogGroup (CcLogGroup) property Deletion | bridge-refusal | 1 | 1 | 1 | 1 |
| context lookup: cc-api-provider:account=12345678:exactIdentifier=test-cluster-lookup:propertiesT | missing-context | 1 | 1 | 1 | 1 |
| context lookup: cc-api-provider:account=12345678:exactIdentifier=test-instance-lookup:properties | missing-context | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] template transforms AWS::SecretsManager-2024-09-16 are not supported | bridge-refusal | 1 | 1 | 0 | 0 |
| context lookup: availability-zones:account=12345678:region=us-east-1 | missing-context | 1 | 1 | 1 | 1 |
| CloudAssemblyError: Unable to find artifact with id "aws-cdk-s3-notifications-scoped-permissions" | other | 1 | 1 | 1 | 1 |
| (any missing CFN type, 26 distinct) | cfn-type-missing | 84 | 84 | 68 | |

### CFN types absent from the bridge-data index (26 types; classes: absent-from-awscc 26 types/84 apps)

| CFN type | Class | awscc resource / nearest | Apps | First | Sole |
|---|---|---|---|---|---|
| AWS::AppSync::GraphQLSchema | absent-from-awscc | awscc_appsync_api, awscc_appsync_api_cache | 30 | 30 | 30 |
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
| AWS::WAFv2::WebACL | absent-from-awscc | awscc_wafv2_ip_set, awscc_wafv2_logging_configuration | 2 | 2 | 2 |
| AWS::EC2::ClientVpnEndpoint | absent-from-awscc | awscc_ec2_application_status_check, awscc_ec2_capacity_manager_data_export | 2 | 2 | 0 |
| AWS::EC2::ClientVpnTargetNetworkAssociation | absent-from-awscc | awscc_ec2_application_status_check, awscc_ec2_capacity_manager_data_export | 2 | 0 | 0 |
| AWS::Logs::Transformer | absent-from-awscc | awscc_b2bi_transformer, awscc_glue_ml_transform | 2 | 2 | 2 |
| AWS::SES::ReceiptRule | absent-from-awscc | awscc_ses_configuration_set, awscc_ses_configuration_set_event_destination | 2 | 2 | 2 |
| AWS::Pinpoint::App | absent-from-awscc | awscc_accountaccess_application, awscc_amplify_app | 1 | 1 | 1 |
| AWS::EC2::NetworkAclEntry | absent-from-awscc | awscc_ec2_application_status_check, awscc_ec2_capacity_manager_data_export | 1 | 1 | 1 |
| AWS::EMR::Cluster | absent-from-awscc | awscc_cloudhsm_cluster, awscc_dax_cluster | 1 | 1 | 1 |
| AWS::DataBrew::Recipe | absent-from-awscc | awscc_databrew_dataset, awscc_databrew_job | 1 | 1 | 1 |
| AWS::EMRContainers::VirtualCluster | absent-from-awscc | - | 1 | 1 | 0 |

### Bridge defects and other non-engine failures (every recorded error; group | normalised message)

| Group / message | Apps | First | Examples |
|---|---|---|---|
| bridge-refusal | bridge: [cdktn-bridge] <path> is an <path> pipeline, which is not supported: it deploys each Stage's stacks throu | 12 | 12 | pipelines/integ.cross-account-pipeline-action; pipelines/integ.newpipeline-reduce-stagerole-scope |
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
| bridge-refusal | bridge: [cdktn-bridge] <path> (SigningProfileWithName6D0F168B): AWS::Signer::SigningProfile (CcSigningProfile) pr | 1 | 1 | signer__integ.signing-profile |
| bridge-refusal | bridge: [cdktn-bridge] cdktn:awscc: Ref ${Token[Import-SSM-Parameter.StringParameter.Resource.LogicalID.15]}: no  | 1 | 1 | ssm/integ.import-parameter |
| bridge-refusal | bridge: [cdktn-bridge] <path> (StateMachineWithCMKEncryptionConfiguration10773462): AWS::StepFunctions::StateMach | 1 | 1 | stepfunctions/integ.state-machine-and-activity-cmk |
| bridge-refusal | bridge: [cdktn-bridge] <path> (StateMachineWithCMKWithCWLEncryptionE07EB791): AWS::StepFunctions::StateMachine (C | 1 | 1 | stepfunctions/integ.state-machine-cmk-with-cwl-enc |
| bridge-refusal | bridge: [cdktn-bridge] <path> (Canary11957FE2): AWS::Synthetics::Canary (CcCanary) property KmsKeyArn: a CloudFor | 1 | 1 | synthetics/integ.canary-environment-variables-encr |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyBucketF68F3FF0): AWS::S3::Bucket (CcBucket) property BogusProperty: unknown prop | 1 | 1 | core/integ.cloudformation-validate-plugin |
| bridge-refusal | bridge: [cdktn-bridge] Fn::Split of an absent value (a flattened nested stack has no TemplateURL) | 1 | 1 | core/integ.nested-stack-suppress-template-indentat |

First-error groups: cfn-type-missing 84, bridge-refusal 27, engine-unsupported 21, missing-context 11, validate-error 9, other 2

Timings (ms per app, 2 synth passes + validate): {"appsMsTotal":11001176,"meanMs":7369,"p50":7461,"p95":9279,"p99":11039,"max":17718,"slowest":[["aws-codebuild__test__integ.project-standard-image",17718],["aws-codebuild__test__integ.project-fleet-custom-instance-type",12921],["aws-cloudformation__test__integ.core-cross-region-references",12848],["aws-codebuild__test__integ.project-fleet-attribute-based-compute",12828],["aws-eks-v2__test__integ.eks-helm-asset",12568]]}
Other: {"firstErrorInAssertionStack":1,"failedAppsWithErrorInBothStackKinds":0,"failedAppsOnlyAssertionErrors":1,"failedAppsUncaughtErrors":53,"lossesInPassingApps":[["<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",265],["<x> Metadata.aws:cdk:do-not-refactor dropped",46],["<x> UpdatePolicy.<x> approximated: create_before_destroy + replace_triggered_by terraform_",29],["my<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",22],["<x> UpdatePolicy.<x> absent or false: an <x> change upgrades the domain in place (<x> woul",20],["<x> Metadata.guard dropped",11],["myapi<x> Metadata.aws:cdk:do-not-refactor dropped",8],["myapi<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",6],["Key961B73FD <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",5],["keyFEDD6EC0 <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",4]],"passingResourceTypes":282,"passingResources":26599,"passingDataSources":2185,"validateFailures":9}
