### Denominators and pass rates

| Measure | Apps | % of all | % of baseline-OK |
|---|---|---|---|
| all integ apps | 1493 | 100.0% | 103.5% |
| stock CFN synth OK (baseline) | 1443 | 96.7% | 100.0% |
| bridge synth OK | 1255 | 84.1% | 87.0% |
| whole app passes (synth + validate) | 1248 | 83.6% | 86.5% |
| passes if the DeployAssert stack is ignored | 1249 | 83.7% | 86.6% |

Outcomes: pass 1248, synth-fail 188, baseline-failure 50, validate-fail 7; indeterminate (assertion-stack construct-time error): 0

### Per module (top 30 by app count)

| Module | Apps | Baseline OK | Pass | Pass (ignore assertion) | Pass % of all | Pass % of baseline-OK |
|---|---|---|---|---|---|---|
| aws-stepfunctions-tasks | 87 | 87 | 75 | 75 | 86% | 86% |
| aws-ecs | 77 | 77 | 77 | 77 | 100% | 100% |
| aws-ec2 | 76 | 70 | 63 | 63 | 83% | 90% |
| aws-rds | 61 | 59 | 56 | 56 | 92% | 95% |
| aws-lambda | 47 | 47 | 43 | 43 | 91% | 91% |
| aws-codepipeline-actions | 45 | 42 | 40 | 40 | 89% | 95% |
| aws-ecs-patterns | 45 | 43 | 31 | 31 | 69% | 72% |
| aws-apigateway | 43 | 42 | 42 | 42 | 98% | 100% |
| aws-appsync | 43 | 42 | 14 | 14 | 33% | 33% |
| aws-codebuild | 41 | 41 | 38 | 38 | 93% | 93% |
| aws-cloudfront | 40 | 39 | 38 | 38 | 95% | 97% |
| aws-dynamodb | 34 | 34 | 32 | 32 | 94% | 94% |
| aws-elasticloadbalancingv2 | 34 | 31 | 29 | 29 | 85% | 94% |
| aws-s3 | 34 | 31 | 30 | 30 | 88% | 97% |
| aws-stepfunctions | 34 | 34 | 32 | 32 | 94% | 94% |
| aws-bedrockagentcore | 33 | 33 | 12 | 12 | 36% | 36% |
| aws-eks | 32 | 32 | 21 | 21 | 66% | 66% |
| aws-cognito | 29 | 28 | 27 | 27 | 93% | 96% |
| aws-s3-deployment | 27 | 27 | 27 | 27 | 100% | 100% |
| aws-iam | 25 | 22 | 20 | 20 | 80% | 91% |
| aws-lambda-event-sources | 25 | 25 | 25 | 25 | 100% | 100% |
| aws-events-targets | 24 | 24 | 17 | 17 | 71% | 71% |
| aws-autoscaling | 23 | 23 | 21 | 21 | 91% | 91% |
| aws-cloudfront-origins | 23 | 23 | 23 | 23 | 100% | 100% |
| custom-resources | 23 | 23 | 22 | 22 | 96% | 96% |
| aws-eks-v2 | 22 | 22 | 15 | 15 | 68% | 68% |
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

### Ranked blockers (denominator: 195 baseline-OK apps that did not pass)

(a) first error, (b) appears anywhere (static scan of the stock templates plus every recorded error), (c) sole blocker (b-set has exactly this one). Ranked by (b). Individual missing types are in their own table.

| Blocker | Group | (a) first | (b) any | (c) sole | (c) sole, stack under test only |
|---|---|---|---|---|---|
| Docker image asset | asset-docker-image | 48 | 48 | 40 | 40 |
| nested stacks | engine-unsupported | 3 | 20 | 3 | 3 |
| UpdatePolicy |  | 0 | 12 | 2 | 2 |
| «GivenStageConstruct» The given Stage construct ('PipelineStack/Beta') should contain at least one S | other | 6 | 6 | 6 | 6 |
| template section Transform |  | 0 | 5 | 0 | 0 |
| bridge: [cdktn-bridge] Ref on AWS::Events::Rule: ref table status conditional (optional-part-in-cfn- | bridge-refusal | 4 | 4 | 4 | 4 |
| resource/output Condition with deploy-time inputs | engine-unsupported | 3 | 3 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.328]}:aud" is used as the key i | other | 2 | 2 | 0 | 0 |
| bridge: [cdktn-bridge] <path> (MyLambdaExtensionAFA1476A): AWS::AppConfig::Extension (CcExtension) p | bridge-refusal | 1 | 1 | 1 | 1 |
| CloudAssemblyError: Unable to find artifact with id "aws-cdk-autoscaling-deletion-protection" | other | 1 | 1 | 0 | 0 |
| [«KeyMustResolveToString» "${Token[TOKEN.18]}" is used as the key in a map so must resolve to a stri | other | 1 | 1 | 1 | 1 |
| [«KeyMustResolveToString» "${Token[TOKEN.17]}" is used as the key in a map so must resolve to a stri | other | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (JenkinsProviderJenkinsBuildProviderResourceD9231CAC): AWS::CodePipeli | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (LTWithVolumeInitRate7F8BB1FD): AWS::EC2::LaunchTemplate (CcLaunchTemp | bridge-refusal | 1 | 1 | 1 | 1 |
| bridge: [cdktn-bridge] <path> (VPCFlowLogsS3WithDestinationOptionsFlowLog030C15B2): AWS::EC2::FlowLo | bridge-refusal | 1 | 1 | 1 | 1 |
| context lookup: vpc-provider:account=123456789012:filter.isDefault=true:region=us-east-1:returnA | missing-context | 1 | 1 | 1 | 1 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.187]}:aud" is used as the key i | other | 1 | 1 | 1 | 1 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.213]}:aud" is used as the key i | other | 1 | 1 | 1 | 1 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.181]}:aud" is used as the key i | other | 1 | 1 | 1 | 1 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.183]}:aud" is used as the key i | other | 1 | 1 | 1 | 1 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.394]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.191]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.174]}:aud" is used as the key i | other | 1 | 1 | 1 | 1 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.340]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.325]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.370]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.591]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.332]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.554]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| Resolution error: Resolution error: Resolution error: "${Token[TOKEN.361]}:aud" is used as the key i | other | 1 | 1 | 0 | 0 |
| (any missing CFN type, 23 distinct) | cfn-type-missing | 78 | 79 | 65 | |

### CFN types absent from the bridge-data index (23 types; classes: absent-from-awscc 23 types/79 apps)

| CFN type | Class | awscc resource / nearest | Apps | First | Sole |
|---|---|---|---|---|---|
| AWS::AppSync::GraphQLSchema | absent-from-awscc | awscc_appsync_api, awscc_appsync_api_cache | 29 | 29 | 29 |
| AWS::BedrockAgentCore::GatewayTarget | absent-from-awscc | awscc_bedrockagentcore_api_key_credential_provider, awscc_bedrockagentcore_browser_custom | 9 | 8 | 8 |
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
| other | «GivenStageConstruct» The given Stage construct ('PipelineStack/Beta') should contain at least one Stack | 6 | 6 | pipelines/integ.newpipeline-with-codebuild-logging; pipelines/integ.newpipeline-with-codestar-connecti |
| bridge-refusal | bridge: [cdktn-bridge] Ref on AWS::Events::Rule: ref table status conditional (optional-part-in-cfn-ref) | 4 | 4 | events-targets/api-destination__integ.api-destinat; events-targets/api-gateway__integ.api-gateway |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.328]}:aud" is used as the key in a map so | 2 | 2 | eks/integ.eks-cluster-native-oidc; eks/integ.eks-inference-nodegroup |
| bridge-refusal | bridge: [cdktn-bridge] <path> (MyLambdaExtensionAFA1476A): AWS::AppConfig::Extension (CcExtension) property Actio | 1 | 1 | appconfig/integ.extension |
| other | CloudAssemblyError: Unable to find artifact with id "aws-cdk-autoscaling-deletion-protection" | 1 | 1 | autoscaling/integ.asg-deletion-protection |
| other | [«KeyMustResolveToString» "${Token[TOKEN.18]}" is used as the key in a map so must resolve to a string, but it | 1 | 1 | codebuild/integ.report-group-delete-reports |
| other | [«KeyMustResolveToString» "${Token[TOKEN.17]}" is used as the key in a map so must resolve to a string, but it | 1 | 1 | codebuild/integ.report-group |
| bridge-refusal | bridge: [cdktn-bridge] <path> (JenkinsProviderJenkinsBuildProviderResourceD9231CAC): AWS::CodePipeline::CustomAct | 1 | 1 | codepipeline-actions/integ.pipeline-jenkins |
| bridge-refusal | bridge: [cdktn-bridge] <path> (LTWithVolumeInitRate7F8BB1FD): AWS::EC2::LaunchTemplate (CcLaunchTemplate) propert | 1 | 1 | ec2/integ.launch-template-volume-initialization-ra |
| bridge-refusal | bridge: [cdktn-bridge] <path> (VPCFlowLogsS3WithDestinationOptionsFlowLog030C15B2): AWS::EC2::FlowLog (CcFlowLog) | 1 | 1 | ec2/integ.vpc-flow-logs |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.187]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.alb-controller |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.213]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.eks-cluster-imported |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.181]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.eks-cluster-native-oidc |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.183]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.eks-cluster-removal-policy |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.394]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.eks-cluster |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.191]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.eks-helm-asset |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.393]}:aud" is used as the key in a map so | 1 | 0 | eks-v2/integ.eks-helm-asset |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.174]}:aud" is used as the key in a map so | 1 | 1 | eks-v2/integ.eks-inference-nodegroup |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.340]}:aud" is used as the key in a map so | 1 | 1 | eks/integ.alb-controller-authapi |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.325]}:aud" is used as the key in a map so | 1 | 1 | eks/integ.alb-controller |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.370]}:aud" is used as the key in a map so | 1 | 1 | eks/integ.eks-cluster-imported |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.591]}:aud" is used as the key in a map so | 1 | 1 | eks/integ.eks-cluster-ipv6 |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.332]}:aud" is used as the key in a map so | 1 | 1 | eks/integ.eks-cluster-removal-policy |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.554]}:aud" is used as the key in a map so | 1 | 1 | eks/integ.eks-cluster |
| other | Resolution error: Resolution error: Resolution error: "${Token[TOKEN.361]}:aud" is used as the key in a map so | 1 | 1 | eks/integ.eks-helm-asset |

First-error groups: cfn-type-missing 78, asset-docker-image 48, other 32, bridge-refusal 19, engine-unsupported 9, validate-error 7, missing-context 2

Timings (ms per app, 2 synth passes + validate): {"appsMsTotal":10989667,"meanMs":7361,"p50":7784,"p95":9511,"p99":11077,"max":17925,"slowest":[["aws-codebuild__test__integ.project-standard-image",17925],["aws-codebuild__test__integ.project-fleet-custom-instance-type",13613],["aws-codebuild__test__integ.project-fleet-attribute-based-compute",13327],["aws-lambda__test__integ.ruby.file",12899],["aws-iam__test__integ.imported-role",12671]]}
Other: {"firstErrorInAssertionStack":1,"failedAppsWithErrorInBothStackKinds":0,"failedAppsOnlyAssertionErrors":1,"failedAppsUncaughtErrors":97,"lossesInPassingApps":[["<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",204],["<x> Metadata.aws:cdk:do-not-refactor dropped",44],["<x> UpdatePolicy.<x> approximated: create_before_destroy + replace_triggered_by terraform_",24],["<x> UpdatePolicy.<x> absent or false: an <x> change upgrades the domain in place (<x> woul",20],["my<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",19],["<x> Metadata.guard dropped",11],["myapi<x> <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",8],["myapi<x> Metadata.aws:cdk:do-not-refactor dropped",8],["<x> <x>.<x> dropped (context <x> needs cfncompat_wait_condition_handle + cfncompat_wait_co",6],["Key961B73FD <x>=Retain has no Terraform equivalent: dropped (destroy deletes)",5]],"passingResourceTypes":270,"passingResources":22817,"passingDataSources":2044,"validateFailures":7}
