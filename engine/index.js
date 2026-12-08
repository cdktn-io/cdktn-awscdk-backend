// @ts-check
'use strict';
/**
 * CDK CLI plugin: registers the `terraform` deployment engine. Load it with `--plugin <path to this file>` or the
 * `plugin` list in cdk.json; configure it under `engines.terraform` in cdk.json (docs/cli.md).
 */
const { TerraformEngine } = require('./lib/engine');

module.exports = {
  version: '1',
  /** @param {{ registerDeploymentEngineAlpha?: (engine: unknown) => void }} host */
  init(host) {
    if (!host.registerDeploymentEngineAlpha) {
      throw new Error('this CDK CLI has no deployment engine support (registerDeploymentEngineAlpha)');
    }
    host.registerDeploymentEngineAlpha(new TerraformEngine());
  },
};
