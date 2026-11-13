/**
 * The context and environment aws-cdk's integ runner synthesizes an integ app with when it writes or checks a snapshot
 * (@aws-cdk/integ-runner 2.205.6 as installed in the fork, lib/runner/cdk-test-app.js `getContext('snapshot')`,
 * `DEFAULT_SYNTH_OPTIONS`; lib/engines/toolkit-lib.js `synth`). Re-implemented here because the runner's modules do
 * not load outside its own bundle; every value below is read from, or copied from, those files.
 *
 *   context = feature flags      integ.context.json or cdk.json#context of the test file's directory or an ancestor
 *                                (findTestSpecificContext): the repository root's integ.context.json in aws-cdk;
 *                                without one, the runner's built-in recommended-feature-flags.json
 *           + pragma context     `/// !cdk-integ ... pragma:set-context:k=v` (LegacyIntegTestSuite.getPragmaContext)
 *           + lookup dummies     DEFAULT_SYNTH_OPTIONS.context when the test enables lookups (the golden snapshot's
 *                                integ.json `enableLookups`, the runner's first guess; it re-synthesizes if the app disagrees)
 *           + 'aws:cdk:disable-creation-stack-traces': true
 *           + toolkit-lib settings: aws:cdk:disable-version-reporting, failSynthOnValidationErrors false
 *   env     = DEFAULT_SYNTH_OPTIONS.env (CDK_INTEG_ACCOUNT=12345678, CDK_INTEG_REGION=test-region, ...)
 *
 * '@aws-cdk/core:target-partitions' is set to undefined by the runner, i.e. left out.
 */
const fs = require('fs');
const path = require('path');

const PRAGMA = '/// !cdk-integ';
const SET_CONTEXT = 'pragma:set-context:';

/** findTestSpecificContext: starts at the test file path itself, as the runner calls it, and walks up to the root */
function testSpecificContext(file) {
  for (let d = path.resolve(file); ; d = path.dirname(d)) {
    for (const [f, pick] of [['integ.context.json', j => j], ['cdk.json', j => j && j.context]]) {
      const p = path.join(d, f);
      if (fs.existsSync(p) && fs.statSync(p).isFile()) { const c = pick(JSON.parse(fs.readFileSync(p, 'utf8'))); if (c !== undefined) { return { context: c, source: p }; } }
    }
    if (path.dirname(d) === d) { return undefined; }
  }
}

/** LegacyIntegTestSuite.getPragmaContext */
function pragmaContext(file) {
  const line = fs.readFileSync(file, 'utf8').split('\n').find(x => x.startsWith(PRAGMA + ' '));
  if (!line) { return {}; }
  const out = {};
  for (const p of line.substring(PRAGMA.length).trim().split(' ').filter(x => x.startsWith(SET_CONTEXT))) {
    const [k, v] = p.substring(SET_CONTEXT.length).split('=');
    if (k == null || v == null) { throw new Error(`invalid set-context pragma in ${file}: ${p}`); }
    out[k] = v;
  }
  return out;
}

/** the golden snapshot's enableLookups (integ.<name>.js.snapshot/integ.json); false without a snapshot */
function snapshotEnableLookups(file) {
  const p = path.join(file.replace(/\.ts$/, '.js.snapshot'), 'integ.json');
  if (!fs.existsSync(p)) { return { enableLookups: false, snapshot: false }; }
  return { enableLookups: JSON.parse(fs.readFileSync(p, 'utf8')).enableLookups === true, snapshot: true };
}

/** DEFAULT_SYNTH_OPTIONS of cdk-test-app.js (integ-runner 2.205.6), verbatim */
const DEFAULT_SYNTH_OPTIONS = {
  context: {
    'aws:cdk:availability-zones:fallback': ['test-region-1a', 'test-region-1b', 'test-region-1c'],
    'availability-zones:account=12345678:region=test-region': ['test-region-1a', 'test-region-1b', 'test-region-1c'],
    'ssm:account=12345678:parameterName=/aws/service/ami-amazon-linux-latest/amzn-ami-hvm-x86_64-gp2:region=test-region': 'ami-1234',
    'ssm:account=12345678:parameterName=/aws/service/ami-amazon-linux-latest/amzn2-ami-hvm-x86_64-gp2:region=test-region': 'ami-1234',
    'ssm:account=12345678:parameterName=/aws/service/ecs/optimized-ami/amazon-linux/recommended:region=test-region': '{"image_id": "ami-1234"}',
    'ami:account=12345678:filters.image-type.0=machine:filters.name.0=amzn-ami-vpc-nat-*:filters.state.0=available:owners.0=amazon:region=test-region': 'ami-1234',
    'vpc-provider:account=12345678:filter.isDefault=true:region=test-region:returnAsymmetricSubnets=true': {
      vpcId: 'vpc-60900905',
      subnetGroups: [{
        type: 'Public', name: 'Public',
        subnets: [
          { subnetId: 'subnet-e19455ca', availabilityZone: 'us-east-1a', routeTableId: 'rtb-e19455ca' },
          { subnetId: 'subnet-e0c24797', availabilityZone: 'us-east-1b', routeTableId: 'rtb-e0c24797' },
          { subnetId: 'subnet-ccd77395', availabilityZone: 'us-east-1c', routeTableId: 'rtb-ccd77395' },
        ],
      }],
    },
  },
  env: {
    CDK_INTEG_ACCOUNT: '12345678',
    CDK_INTEG_REGION: 'test-region',
    CDK_INTEG_HOSTED_ZONE_ID: 'Z23ABC4XYZL05B',
    CDK_INTEG_HOSTED_ZONE_NAME: 'example.com',
    CDK_INTEG_DOMAIN_NAME: '*.example.com',
    CDK_INTEG_CERT_ARN: 'arn:aws:acm:test-region:12345678:certificate/86468209-a272-595d-b831-0efb6421265z',
    CDK_INTEG_SUBNET_ID: 'subnet-0dff1a399d8f6f92c',
  },
};

/** the integ runner's snapshot synth context and env for one test file; `fork`: the aws-cdk checkout */
function integSynthOptions(file, fork) {
  const recommended = path.join(fork, 'node_modules/@aws-cdk/integ-runner/lib/recommended-feature-flags.json');
  const specific = testSpecificContext(file);
  const flags = specific ? specific.context : JSON.parse(fs.readFileSync(recommended, 'utf8'));
  const lookups = snapshotEnableLookups(file);
  const context = {
    ...flags,
    ...pragmaContext(file),
    ...(lookups.enableLookups ? DEFAULT_SYNTH_OPTIONS.context : {}),
    'aws:cdk:disable-creation-stack-traces': true,
    // the runner sets it to undefined after the flags (the fork's integ.context.json has ["aws", "aws-cn"]): left out
    '@aws-cdk/core:target-partitions': undefined,
    // the runner's toolkit-lib (contextFromSettings, bundled in lib/workers/extract/index.js) with versionReporting,
    // pathMetadata and assetMetadata false: the enable keys are left unset, version reporting is disabled, and the app
    // is told the toolkit handles validation reports (so the repository's strictCfnValidateErrors flag does not fail
    // synth on a warning; the runner itself synthesizes with validateStacks false). bundling-stacks: harness.js
    'aws:cdk:disable-version-reporting': true,
    '@aws-cdk/core:failSynthOnValidationErrors': false,
  };
  return { context, env: DEFAULT_SYNTH_OPTIONS.env, meta: { flags: specific ? 'test-specific' : 'recommended', enableLookups: lookups.enableLookups, snapshot: lookups.snapshot } };
}

module.exports = { integSynthOptions, DEFAULT_SYNTH_OPTIONS };
