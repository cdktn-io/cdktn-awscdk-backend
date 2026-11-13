/**
 * Docker image asset probes (synthesizer addDockerImageAsset). Usage: tsx probes-dockerassets.ts <src|copy-of-src> <outdir>
 * Each case builds a small app twice: with the bridge and with stock aws-cdk (DefaultStackSynthesizer, the reference).
 * It prints OK/ERROR plus static checks: whether the `dockerImages` entries of the bridge's asset manifest equal stock's
 * apart from the fields that legitimately differ (DIFFERING below), and the image URI / repository name expressions the
 * resources receive (Terraform) next to stock's Fn::Sub. Asset hashes are shown as <hash>. Nothing is built or pushed.
 * `validate-dockerassets.sh` runs terraform/tofu validate on every case that synthesizes.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as ecrAssets from 'aws-cdk-lib/aws-ecr-assets';
import type { Construct } from 'constructs';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);
fs.mkdirSync(outRoot, { recursive: true });

const CTX = { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' } };
const DIR = path.join(__dirname, 'apps', 'docker-image');
/**
 * Destination fields the bridge leaves out like its file assets do (no publishing role: cdk-assets uses the caller's
 * credentials, as with CliCredentialsStackSynthesizer). The destination key's 8-char suffix is a hash of the destination,
 * so it differs as a consequence; keys are compared without it.
 */
const DIFFERING = ['assumeRoleArn', 'assumeRoleExternalId', 'assumeRoleAdditionalOptions'];

type Synth = Record<string, any>;
interface Case { build: (app: cdk.App, synth: (o?: Synth) => cdk.StackProps) => cdk.Stack[]; bridgeOpts?: Synth; stockOpts?: Synth }

const HASH = /[0-9a-f]{64}/g;
const h = (s: string) => s.replace(HASH, '<hash>');
const omit = (o: any, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

/** dockerImages entries of every asset manifest in an assembly dir: artifact → asset id → { displayName, source, destinations } */
function images(dir: string) {
  const out: Record<string, any> = {};
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.assets.json')).sort()) {
    const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (!Object.keys(m.dockerImages ?? {}).length) { continue; }
    out[f] = Object.fromEntries(Object.entries<any>(m.dockerImages).map(([id, e]) => [id, {
      ...e, destinations: Object.fromEntries(Object.entries<any>(e.destinations).map(([k, d]) => [k.replace(/-[0-9a-f]{8}$/, ''), omit(d, DIFFERING)])),
    }]));
  }
  return out;
}
/** stock destination fields absent from the bridge's entries (expected: DIFFERING only) */
function droppedFields(dir: string) {
  const s = new Set<string>();
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.assets.json'))) {
    for (const e of Object.values<any>(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).dockerImages ?? {})) {
      for (const d of Object.values<any>(e.destinations)) { for (const k of Object.keys(d)) { if (DIFFERING.includes(k)) { s.add(k); } } }
    }
  }
  return [...s].sort();
}
/** every string (Terraform JSON) or Fn::Sub (CFN template) that mentions the image repository, hashes masked */
function imageRefs(node: any, cfn: boolean, out = new Set<string>()): Set<string> {
  if (typeof node === 'string') { if (!cfn && /container-assets|dkr\.ecr/.test(node)) { out.add(h(node)); } return out; }
  if (Array.isArray(node)) { node.forEach(n => imageRefs(n, cfn, out)); return out; }
  if (node && typeof node === 'object') {
    if (cfn && node['Fn::Sub'] !== undefined) { const s = JSON.stringify(node['Fn::Sub']); if (/container-assets|dkr\.ecr/.test(s)) { out.add(h(s)); return out; } }
    for (const v of Object.values(node)) { imageRefs(v, cfn, out); }
  }
  return out;
}

function run(name: string, c: Case) {
  const outdir = path.join(outRoot, name);
  const cfnOut = path.join(outRoot, `${name}.cfn`);
  fs.rmSync(outdir, { recursive: true, force: true });
  fs.rmSync(cfnOut, { recursive: true, force: true });
  let stock: any;
  try {
    const capp = new cdk.App({ outdir: cfnOut, context: CTX });
    const ss = c.build(capp, o => ({ synthesizer: new cdk.DefaultStackSynthesizer({ ...c.stockOpts, ...o }) }));
    capp.synth();
    const refs = new Set<string>();
    for (const f of fs.readdirSync(cfnOut).filter(x => x.endsWith('.template.json')).sort()) { imageRefs(JSON.parse(fs.readFileSync(path.join(cfnOut, f), 'utf8')), true, refs); }
    stock = { images: images(cfnOut), refs: [...refs], dropped: droppedFields(cfnOut) };
  } catch (e: any) { stock = { error: String(e.message).split('\n')[0] }; }
  try {
    const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1', ...c.bridgeOpts }), context: CTX });
    const ss = c.build(app, () => ({}));
    app.synth();
    const dir = path.join(outdir, 'terraform', 'stacks');
    const refs: Record<string, string[]> = {};
    for (const st of fs.readdirSync(dir).sort()) { refs[st] = [...imageRefs(JSON.parse(fs.readFileSync(path.join(dir, st, 'cdk.tf.json'), 'utf8')), false)]; }
    const mine = images(outdir);
    const manifest = stock.error ? `no stock reference (${stock.error})` : JSON.stringify(mine) === JSON.stringify(stock.images) ? `stock except ${JSON.stringify(stock.dropped)}` : 'DIFFERS';
    const reported = ss.flatMap(s => (bridge.reportFor(s).images ?? []).map((i: any) => `${i.source}:${h(i.repositoryName)}:${h(i.imageTag)}`));
    // the cfncompat sub templates of the Terraform JSON against stock's Fn::Sub templates (same set: same strings, same placeholders)
    const tfSubs = new Set(Object.values(refs).flat().flatMap(r => [...r.matchAll(/provider::cfncompat::sub\("((?:[^"\\]|\\.)*)"/g)].map(m => JSON.parse(`"${m[1]}"`).replace(/\$\$\{/g, '${'))));
    const cfnSubs = new Set((stock.refs ?? []).map((r: string) => { const v = JSON.parse(r); return Array.isArray(v) ? v[0] : v; }));
    const uri = stock.error ? 'no stock reference' : JSON.stringify([...tfSubs].sort()) === JSON.stringify([...cfnSubs].sort()) ? 'stock' : 'DIFFERS';
    console.log(name, 'OK', JSON.stringify({ manifest, uri, entries: Object.fromEntries(Object.entries(mine).map(([f, e]) => [f, Object.keys(e).map(h)])), reported, tf: refs, stockSub: stock.refs }));
    if (manifest === 'DIFFERS') { console.log(`  bridge ${h(JSON.stringify(mine))}\n  stock  ${h(JSON.stringify(stock.images))}`); }
  } catch (e: any) { console.log(name, 'ERROR', String(e.message).split('\n')[0].replace(/\$\{Token\[[^\]]+\]\}/g, '<token>').slice(0, 400)); }
}

/** a resource that reads the value (a stack of outputs only would trip stock's empty-Resources validation warning) */
const use = (s: Construct, id: string, value: string) => new ssm.StringParameter(s, id, { stringValue: value });
const vpcOf = (s: Construct) => new ec2.Vpc(s, 'Vpc', { maxAzs: 2, natGateways: 0, subnetConfiguration: [{ name: 'pub', subnetType: ec2.SubnetType.PUBLIC }] });

// 1. ecs ContainerImage.fromAsset in a Fargate task definition: image URI in the container definition, pull grant on the repository ARN
run('ecs-fromasset', { build: (app, synth) => {
  const s = new cdk.Stack(app, 'P', synth());
  const td = new ecs.FargateTaskDefinition(s, 'Task');
  td.addContainer('web', { image: ecs.ContainerImage.fromAsset(DIR), memoryLimitMiB: 512 });
  return [s];
} });

// 2. lambda DockerImageFunction / DockerImageCode.fromImageAsset with build args, target, platform, file and cache options
run('lambda-docker-function', { build: (app, synth) => {
  const s = new cdk.Stack(app, 'P', synth());
  new lambda.DockerImageFunction(s, 'Fn', {
    architecture: lambda.Architecture.ARM_64,
    code: lambda.DockerImageCode.fromImageAsset(DIR, {
      buildArgs: { GREETING: 'hi' }, target: 'runtime', platform: ecrAssets.Platform.LINUX_ARM64,
      cacheFrom: [{ type: 'registry', params: { ref: 'example.invalid/cache:latest' } }], cacheTo: { type: 'inline' },
      cmd: ['cat', '/greeting'],
    }),
  });
  return [s];
} });

// 3. ecr-assets DockerImageAsset directly, every source option stock writes (file, contexts, secrets, ssh, network mode, outputs, cache disabled, assetName)
run('ecr-asset-direct', { build: (app, synth) => {
  const s = new cdk.Stack(app, 'P', synth());
  const a = new ecrAssets.DockerImageAsset(s, 'Image', {
    directory: DIR, file: 'Dockerfile.alt', buildContexts: { extra: DIR }, buildSecrets: { token: 'env=TOKEN' }, buildSsh: 'default',
    networkMode: ecrAssets.NetworkMode.HOST, outputs: ['type=docker'], cacheDisabled: true, assetName: 'probe-image', displayName: 'Probe image',
  });
  use(s, 'Uri', a.imageUri);
  new cdk.CfnOutput(s, 'Tag', { value: a.imageTag });
  new cdk.CfnOutput(s, 'Repo', { value: a.repository.repositoryName });
  return [s];
} });

// 4. TarballImageAsset: an executable source (cdk-assets runs `docker load` on the staged tarball)
run('tarball', { build: (app, synth) => {
  const s = new cdk.Stack(app, 'P', synth());
  const a = new ecrAssets.TarballImageAsset(s, 'Tarball', { tarballFile: path.join(DIR, 'image.tar') });
  use(s, 'Uri', a.imageUri);
  return [s];
} });

// 5. an image asset inside a NestedStack: flattened, recorded in the root's manifest (stock: the root's too)
run('nested', { build: (app, synth) => {
  const s = new cdk.Stack(app, 'P', synth());
  const n = new cdk.NestedStack(s, 'Child');
  const fn = new lambda.DockerImageFunction(n, 'Fn', { code: lambda.DockerImageCode.fromImageAsset(DIR) });
  new cdk.CfnOutput(s, 'FnName', { value: fn.functionName });
  return [s];
} });

// 6. an image asset referenced across stacks: the URI is stack-agnostic (pseudo parameters), the asset stays in the producer's manifest
run('cross-stack', { build: (app, synth) => {
  const p = new cdk.Stack(app, 'Producer', synth());
  const a = new ecrAssets.DockerImageAsset(p, 'Image', { directory: DIR });
  use(p, 'Tag', a.imageTag);
  const c = new cdk.Stack(app, 'Consumer', synth());
  use(c, 'Uri', a.imageUri);
  return [p, c];
} });

// 7. deprecated custom repositoryName: stock ignores it for the destination (warning + hash input only); so does the bridge
run('custom-repository-name', { build: (app, synth) => {
  const s = new cdk.Stack(app, 'P', synth());
  const a = new ecrAssets.DockerImageAsset(s, 'Image', { directory: DIR, repositoryName: 'my-custom-repo' });
  use(s, 'Uri', a.imageUri);
  return [s];
} });

// 8. concrete env: account/region specialized into the repository name and URI at synth (urlSuffix folds from the region)
run('concrete-env', { build: (app, synth) => {
  const s = new cdk.Stack(app, 'P', { env: { account: '111111111111', region: 'eu-west-1' }, ...synth() });
  const td = new ecs.FargateTaskDefinition(s, 'Task');
  td.addContainer('web', { image: ecs.ContainerImage.fromAsset(DIR), memoryLimitMiB: 512 });
  return [s];
} });

// 9. synthesizer options: custom repository and tag prefix (stock: the same DefaultStackSynthesizer props)
run('custom-repo-and-prefix', {
  bridgeOpts: { imageAssetsRepositoryName: 'images-${AWS::AccountId}-${AWS::Region}', dockerTagPrefix: 'app-', qualifier: 'q1w2e3r4' },
  stockOpts: { imageAssetsRepositoryName: 'images-${AWS::AccountId}-${AWS::Region}', dockerTagPrefix: 'app-', qualifier: 'q1w2e3r4' },
  build: (app, synth) => {
    const s = new cdk.Stack(app, 'P', synth());
    const a = new ecrAssets.DockerImageAsset(s, 'Image', { directory: DIR });
    use(s, 'Uri', a.imageUri);
    return [s];
  },
});

// 10. ecs service on EC2 with the same asset used twice: one manifest entry, two containers
run('ecs-shared-asset', { build: (app, synth) => {
  const s = new cdk.Stack(app, 'P', synth());
  const cluster = new ecs.Cluster(s, 'Cluster', { vpc: vpcOf(s) });
  const img = ecs.ContainerImage.fromAsset(DIR);
  const td = new ecs.Ec2TaskDefinition(s, 'Task');
  td.addContainer('a', { image: img, memoryLimitMiB: 128 });
  td.addContainer('b', { image: ecs.ContainerImage.fromAsset(DIR), memoryLimitMiB: 128 });
  new cdk.CfnOutput(s, 'ClusterName', { value: cluster.clusterName });
  return [s];
} });
