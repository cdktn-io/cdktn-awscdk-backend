#!/bin/bash
# Sourced by the validate/plan/eval scripts. `provider_init <tool> <mise spec> [init args]` runs init in the cwd:
# both tools install cdktn-io/awscc from their registry (terraform: registry.terraform.io, tofu: registry.opentofu.org)
# and only cdktn-io/cfncompat (unreleased dev builds) from $PLUG. TF_PLUGIN_CACHE_DIR, if set, is used.
provider_init() {
  local tool=$1 v=$2; shift 2
  local host=registry.terraform.io
  [ "$tool" = tofu ] && host=registry.opentofu.org
  cat > registry.tfrc <<TFRC
provider_installation {
  filesystem_mirror {
    path    = "$PLUG"
    include = ["$host/cdktn-io/cfncompat"]
  }
  direct {
    exclude = ["$host/cdktn-io/cfncompat"]
  }
}
plugin_cache_may_break_dependency_lock_file = true
TFRC
  TF_CLI_CONFIG_FILE="$PWD/registry.tfrc" mise x "$v" -- "$tool" init "$@"
}
