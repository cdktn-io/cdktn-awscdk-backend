/**
 * A showcase app as the CDK CLI runs it (cdk.json "app"): the CLI chooses the outdir and passes context, and the
 * synthesis writes `cdk:deployable` artifacts for the deployment engine (docs/cli.md).
 * Usage: tsx cli-app.ts <app a..g> [variant]
 * Context `cliAppLookups=true` leaves out the app's pre-filled lookup context, so the CLI performs the lookups.
 */
import * as cdk from 'aws-cdk-lib';
import { CdktnSynthesisBackend } from '@cdktn/awscdk-backend';

const [appName, variant = 'agnostic'] = process.argv.slice(2);
const mod = require(`./apps/${{ a: 'a-vpc', b: 'b-grant', c: 'c-sfn', d: 'd-notifications', e: 'e-zone-delegation', f: 'f-asset-provider', g: 'g-nested-conditions' }[appName as 'a']}`);
const app = new cdk.App({
  synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1' }),
  context: {
    targetVersions: { terraform: '>=1.16.0', opentofu: '>=1.12.4' },
  },
});
if (app.node.tryGetContext('cliAppLookups') !== 'true' && app.node.tryGetContext('cliAppLookups') !== true) {
  for (const [k, v] of Object.entries<any>(mod.appContext?.(variant) ?? {})) {
    if (app.node.tryGetContext(k) === undefined) { app.node.setContext(k, v); }
  }
}
mod.build(app, variant, true);
app.synth();
