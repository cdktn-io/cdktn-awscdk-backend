# Hand-written, no bridge: two distinct target groups whose ARNs are unknown at validate time.
terraform {
  required_providers {
    awscc = { source = "hashicorp/awscc", version = "1.109.0" }
  }
}
provider "awscc" { region = "us-east-1" }

resource "terraform_data" "one" { input = "one" }
resource "terraform_data" "two" { input = "two" }

resource "awscc_elasticloadbalancingv2_listener" "l" {
  load_balancer_arn = "arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/x/0"
  default_actions = [{
    type = "forward"
    forward_config = {
      target_groups = [
        { target_group_arn = terraform_data.one.id, weight = 1 },
        { target_group_arn = terraform_data.two.id, weight = 1 },
      ]
    }
  }]
}

# control: the same two entries with known, distinct values
resource "awscc_elasticloadbalancingv2_listener" "known" {
  load_balancer_arn = "arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/x/0"
  default_actions = [{
    type = "forward"
    forward_config = {
      target_groups = [
        { target_group_arn = "arn:one", weight = 1 },
        { target_group_arn = "arn:two", weight = 1 },
      ]
    }
  }]
}
