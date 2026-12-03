#!/usr/bin/env node
/**
 * Mechanical selection of the coverage-corpus apps for T1, from the round-3 sweep (integ context), never by hand:
 *   1. outcome `pass` in the sweep (bridge synth + terraform validate);
 *   2. at least one managed resource, and every managed resource type is an awscc type whose CloudFormation type is
 *      real in the pinned emulator (real-types.json); any other managed type (terraform_data,
 *      cfncompat_custom_resource, a blob awscc type) excludes the app;
 *   3. no awscc_s3_bucket (unnamed buckets and refused bucket properties are emulator bugs) and no custom resource.
 * Data sources do not matter (cfncompat's and terraform_remote_state are real reads).
 *
 *   node emulator/corpus/select.js [<all-round3-integ.json>]   → emulator/corpus/selection.json
 * Input: the per-app classification run-round3.sh writes (coverage/all-round3-integ.json, not committed; its
 * summary is coverage/results-round3/integ/). Default: $COV_RESULTS_JSON, else coverage/all-round3-integ.json.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { TF_TO_CFN } = require('../lib/guard');

const ROOT = path.resolve(__dirname, '..', '..');
const input = process.argv[2] || process.env.COV_RESULTS_JSON || path.join(ROOT, 'coverage', 'all-round3-integ.json');
const raw = fs.readFileSync(input);
const apps = JSON.parse(raw).apps;
const committed = JSON.parse(fs.readFileSync(path.join(ROOT, 'coverage', 'results-round3', 'integ', 'summary.json'), 'utf8')).totals;

const pass = apps.filter(a => a.outcome === 'pass');
if (pass.length !== committed.pass) throw new Error(`${input}: ${pass.length} passing apps, the committed round-3 summary says ${committed.pass}`);
const realOnly = pass.filter(a => {
  const types = Object.keys(a.resources || {});
  return types.length > 0 && types.every(t => TF_TO_CFN[t]);
});
const selected = realOnly.filter(a => !a.resources.awscc_s3_bucket && !a.resources.cfncompat_custom_resource);
const excludedBucket = realOnly.filter(a => a.resources.awscc_s3_bucket).map(a => a.id);

const out = {
  rule: 'round-3 integ sweep outcome pass; >=1 managed resource; every managed type an awscc type real in emulator ' +
    `${require('../real-types.json').emulatorVersion} (real-types.json); no awscc_s3_bucket; no custom resource`,
  source: { file: path.relative(ROOT, input).startsWith('..') ? input.replace(require('os').homedir(), '~') : path.relative(ROOT, input), sha256: crypto.createHash('sha256').update(raw).digest('hex'), summary: 'coverage/results-round3/integ/summary.json' },
  counts: { apps: apps.length, pass: pass.length, realTypesOnly: realOnly.length, excludedForBucket: excludedBucket.length, selected: selected.length },
  excludedForBucket: excludedBucket,
  selected: selected.map(a => ({ id: a.id, file: a.file, types: Object.keys(a.resources).sort(), resources: Object.values(a.resources).reduce((x, y) => x + y, 0), stacks: a.stackCount })),
};
fs.writeFileSync(path.join(__dirname, 'selection.json'), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out.counts));
