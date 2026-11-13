# Hand-written, no bridge: CloudFormation documents LogGroupClass DELIVERY (aws-logs/integ.log-group-delivery-class).
terraform {
  required_providers {
    awscc = { source = "hashicorp/awscc", version = "1.109.0" }
  }
}
provider "awscc" { region = "us-east-1" }

resource "awscc_logs_log_group" "delivery" {
  log_group_class = "DELIVERY"
}
