/** Usage: tsx run.ts <app a|b|c> <tf|cfn> <outdir> [variant] */
import * as fs from 'fs';
import * as path from 'path';
const t0 = performance.now();
import * as cdk from 'aws-cdk-lib';
import { CdktnSynthesisBackend, reportFor } from '@cdktn/awscdk-backend';
import { interopStats } from './lib/interop';
const tImport = performance.now();

const [appName, mode, outdir, variant = 'agnostic'] = process.argv.slice(2);
const mod = require(`./apps/${{ a: 'a-vpc', b: 'b-grant', c: 'c-sfn', d: 'd-notifications', e: 'e-zone-delegation', f: 'f-asset-provider', g: 'g-nested-conditions' }[appName as 'a']}`);
const tf = mode === 'tf';
fs.rmSync(outdir, { recursive: true, force: true });
const app = new cdk.App({
  outdir,
  synthesisBackendBeta1: tf ? new CdktnSynthesisBackend({ region: 'us-east-1', retainPolicy: (process.env.BRIDGE_RETAIN_POLICY || undefined) as any }) : undefined,
  context: {
    ...(mod.appContext?.(variant) ?? {}),
    // cdktn validates features against these: provider-defined functions (cfncompat) need terraform >= 1.8 / opentofu
    // >= 1.7, lifecycle destroy (retainPolicy 'forget', the default) terraform >= 1.16.0 / opentofu >= 1.12.4.
    targetVersions: { terraform: '>=1.16.0', opentofu: '>=1.12.4' },
  },
});
const t1 = performance.now();
const stack: cdk.Stack = mod.build(app, variant, tf);
const t2 = performance.now();
app.synth();
const t3 = performance.now();
const summary: any = { app: appName, mode, variant, ms: { import: Math.round(tImport - t0), construct: Math.round(t2 - t1), synth: Math.round(t3 - t2) } };
if (tf) {
  const r = reportFor(stack);
  summary.ms.materialize = Math.round(r.ms.materialize); summary.ms.hostedSynth = Math.round(r.ms.hostedSynth);
  summary.report = r; summary.interop = interopStats;
  summary.files = fs.readdirSync(path.join(outdir, 'terraform', 'stacks'));
  // flattened nested stacks keep their own report (conditions, parameters, losses)
  if (r.nestedStacks) { summary.nestedReports = Object.fromEntries(stack.node.findAll().filter(c => cdk.NestedStack.isNestedStack(c)).map(n => [n.node.path, reportFor(n as cdk.Stack)])); }
}
console.log(JSON.stringify(summary, null, 1));
