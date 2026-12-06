#!/bin/bash
# Sourced by the validate/plan/eval scripts. `provider_init <tool> <mise spec> [init args]` runs init in the cwd:
# terraform installs awscc from the Terraform registry and only cdktn-io/cfncompat (dev builds) from $PLUG; tofu takes
# both from $PLUG, since the OpenTofu registry does not serve cdktn-io/awscc yet. TF_PLUGIN_CACHE_DIR, if set, is used.
provider_init() {
  local tool=$1 v=$2; shift 2
  if [ "$tool" = terraform ]; then
    cat > registry.tfrc <<TFRC
provider_installation {
  filesystem_mirror {
    path    = "$PLUG"
    include = ["registry.terraform.io/cdktn-io/cfncompat"]
  }
  direct {
    exclude = ["registry.terraform.io/cdktn-io/cfncompat"]
  }
}
plugin_cache_may_break_dependency_lock_file = true
TFRC
    TF_CLI_CONFIG_FILE="$PWD/registry.tfrc" mise x "$v" -- terraform init "$@"
  else
    TF_CLI_CONFIG_FILE=/dev/null mise x "$v" -- tofu init -plugin-dir="$PLUG" "$@"
  fi
}
