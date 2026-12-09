/**
 * Explicit stack synthesizer probes (requested-synthesizer.ts). Usage: tsx probes-synthesizer.ts <src|copy-of-src> <outdir>
 * Each case builds a small app with a file asset and a Docker image asset, once with the bridge and, for an accepted
 * case, once with stock aws-cdk and the reference synthesizer: a CliCredentialsStackSynthesizer with the honoured
 * props. It prints OK/ERROR, whether the bridge's asset manifest equals stock's (stock's template entry left out), the
 * destinations, and the notes the bridge reports. Asset hashes are shown as <hash>. Nothing is built or published.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as ecrAssets from 'aws-cdk-lib/aws-ecr-assets';
import * as s3Assets from 'aws-cdk-lib/aws-s3-assets';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import type { Construct } from 'constructs';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);
fs.mkdirSync(outRoot, { recursive: true });

const CTX = { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' } };
const DIR = path.join(__dirname, 'apps', 'docker-image');
const h = (s: string) => s.replace(/[0-9a-f]{64}/g, '<hash>');

interface Case {
  /** the explicit synthesizer of the bridge app's stack (undefined: none) */
  synth?: () => cdk.IStackSynthesizer;
  /** props of the stock CliCredentialsStackSynthesizer reference; undefined: no stock run (a refused case) */
  stock?: cdk.CliCredentialsStackSynthesizerProps;
  bridgeOpts?: Record<string, any>;
  env?: cdk.Environment;
  nested?: boolean;
}

function assets(s: Construct) {
  const f = new s3Assets.Asset(s, 'File', { path: DIR });
  const i = new ecrAssets.DockerImageAsset(s, 'Image', { directory: DIR });
  new ssm.StringParameter(s, 'Uses', { stringValue: cdk.Fn.join('|', [f.s3BucketName, f.s3ObjectKey, i.imageUri]) });
}

function build(app: cdk.App, synthesizer: cdk.IStackSynthesizer | undefined, c: Case): cdk.Stack {
  const s = new cdk.Stack(app, 'P', { synthesizer, env: c.env });
  assets(s);
  if (c.nested) { assets(new cdk.NestedStack(s, 'Inner')); }
  return s;
}

/** asset manifests of an assembly dir, the stack template entries (stock writes one, the bridge none) left out */
function manifests(dir: string) {
  const out: Record<string, any> = {};
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.assets.json')).sort()) {
    const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const files = Object.fromEntries(Object.entries<any>(m.files ?? {}).filter(([, e]) => !/\.template\.json$/.test(e.source?.path ?? '')));
    out[f] = { ...m, files };
  }
  return out;
}
const dests = (m: Record<string, any>) => Object.values(m).flatMap((x: any) => [
  ...Object.values<any>(x.files).flatMap(e => Object.values<any>(e.destinations).map(d => `file ${h(d.bucketName)}/${h(d.objectKey)}`)),
  ...Object.values<any>(x.dockerImages ?? {}).flatMap(e => Object.values<any>(e.destinations).map(d => `image ${h(d.repositoryName)}:${h(d.imageTag)}`)),
]).sort();

function run(name: string, c: Case) {
  const outdir = path.join(outRoot, name);
  const cfnOut = path.join(outRoot, `${name}.cfn`);
  fs.rmSync(outdir, { recursive: true, force: true });
  fs.rmSync(cfnOut, { recursive: true, force: true });
  let stock: any;
  if (c.stock) {
    const capp = new cdk.App({ outdir: cfnOut, context: CTX });
    build(capp, new cdk.CliCredentialsStackSynthesizer(c.stock), c);
    capp.synth();
    stock = manifests(cfnOut);
  }
  try {
    const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1', ...c.bridgeOpts }), context: CTX });
    const s = build(app, c.synth?.(), c);
    app.synth();
    const mine = manifests(outdir);
    const manifest = !stock ? 'no stock reference' : JSON.stringify(mine) === JSON.stringify(stock) ? 'stock CliCredentials' : 'DIFFERS';
    const notes = bridge.reportFor(s).warnings.filter((w: string) => /synthesizer|explicit/i.test(w));
    console.log(name, 'OK', JSON.stringify({ manifest, dests: dests(mine), notes }));
    if (manifest === 'DIFFERS') { console.log(`  bridge ${h(JSON.stringify(mine))}\n  stock  ${h(JSON.stringify(stock))}`); }
  } catch (e: any) { console.log(name, 'ERROR', String(e.message).split('\n')[0].slice(0, 600)); }
}

const custom = { qualifier: 'q1x', fileAssetsBucketName: 'files-${Qualifier}-${AWS::Region}', imageAssetsRepositoryName: 'images-${AWS::AccountId}', bucketPrefix: 'pre/', dockerTagPrefix: 'tag-' };

// accepted: no synthesizer (unchanged), CliCredentialsStackSynthesizer default and with every prop
run('none', { stock: {} });
run('cli-default', { synth: () => new cdk.CliCredentialsStackSynthesizer(), stock: {} });
run('cli-custom', { synth: () => new cdk.CliCredentialsStackSynthesizer(custom), stock: custom });
run('cli-custom-concrete-env', { synth: () => new cdk.CliCredentialsStackSynthesizer(custom), stock: custom, env: { account: '111111111111', region: 'eu-west-1' } });
// the shape of aws-lambda/integ.runtime-config (only the image repository)
run('cli-repo-only', { synth: () => new cdk.CliCredentialsStackSynthesizer({ imageAssetsRepositoryName: 'cdk-integ-lambda-runtime-config' }), stock: { imageAssetsRepositoryName: 'cdk-integ-lambda-runtime-config' } });
// the stack's synthesizer wins over the backend's options; what it leaves unset falls back to them
run('cli-over-backend-options', { synth: () => new cdk.CliCredentialsStackSynthesizer({ qualifier: 'q2' }), bridgeOpts: { assetsBucketName: 'backend-bucket', qualifier: 'qb' }, stock: { qualifier: 'q2', fileAssetsBucketName: 'backend-bucket' } });
// a nested stack's assets go to the root's manifest with the root's destinations
run('cli-nested', { synth: () => new cdk.CliCredentialsStackSynthesizer(custom), stock: custom, nested: true });
// DefaultStackSynthesizer: asset destination props honoured as CliCredentials', CloudFormation-only props recorded
run('default-asset-props', { synth: () => new cdk.DefaultStackSynthesizer(custom), stock: custom });
run('default-cfn-only', { synth: () => new cdk.DefaultStackSynthesizer({ generateBootstrapVersionRule: false, bootstrapStackVersionSsmParameter: '/x/version' }), stock: {} });
// refused: roles, other synthesizers, subclasses
run('default-publishing-role', { synth: () => new cdk.DefaultStackSynthesizer({ fileAssetPublishingRoleArn: 'arn:aws:iam::111111111111:role/pub' }) });
run('default-deploy-roles', { synth: () => new cdk.DefaultStackSynthesizer({ deployRoleArn: 'arn:aws:iam::111111111111:role/d', cloudFormationExecutionRole: 'arn:aws:iam::111111111111:role/x' }) });
run('legacy', { synth: () => new cdk.LegacyStackSynthesizer() });
run('bootstrapless', { synth: () => new cdk.BootstraplessSynthesizer() });
class MySynth extends cdk.CliCredentialsStackSynthesizer {}
run('cli-subclass', { synth: () => new MySynth() });
