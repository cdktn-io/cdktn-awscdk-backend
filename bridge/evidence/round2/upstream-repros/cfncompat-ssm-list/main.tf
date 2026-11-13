# Hand-written, no bridge: what the bridge emits for a CfnParameter of type AWS::SSM::Parameter::Value<List<String>>
# (aws-ssm/integ.list-parameter). CloudFormation accepts that parameter type.
terraform {
  required_providers {
    cfncompat = { source = "cdktn-io/cfncompat", version = "0.4.0-dev" }
  }
}
provider "cfncompat" { region = "us-east-1" }

data "cfncompat_ssm_parameter_value" "list" {
  name       = "/my/list-parameter"
  value_type = "List<String>"
}
