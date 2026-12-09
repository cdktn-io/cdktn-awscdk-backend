#!/usr/bin/env node
/**
 * Classify raw harness results (re-runnable, no app execution).
 *   node classify.js <out-dir> <list-file>[,<list-file>...] [--json summary.json]
 * Per app: outcome, stage, group, key (normalised reason). Plus static blockers from the CFN-backend baseline templates:
 * every CFN type / template feature that the bridge cannot handle, not only the first one it threw on.
 */
const fs = require('fs');
const path = require('path');
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'out'));
const BRIDGE_INDEX = require('../bridge/lib/awscc').readBridgeDataIndex().types; // the bridge data the bridge reads (bridge/src/awscc.ts)

/** reason regexes over the first error text; order matters */
const RULES = [
  [/CfnShapeError/, 'generator-refusal', m => 'CfnShapeError: ' + (m.match(/CfnShapeError[^\n]*/)?.[0] ?? '').slice(0, 120)],
  [/is absent from the bridge-data type index/, 'cfn-type-missing', m => 'type:' + m.match(/(AWS::[A-Za-z0-9]+::[A-Za-z0-9]+)(?: is absent)/)?.[1]],
  [/UpdatePolicy is not supported/, 'engine-unsupported', () => 'UpdatePolicy'],
  [/CreationPolicy is not supported/, 'engine-unsupported', () => 'CreationPolicy'],
  // feat/update-policy messages: the first unsupported key names the planned cfncompat resource
  [/ (UpdatePolicy|CreationPolicy)(\.\w+)+ (needs|has) /, 'engine-unsupported', m => m.match(/ ((?:UpdatePolicy|CreationPolicy)(?:\.\w+)+) (?:needs|has) /)[1]],
  [/AWS::CloudFormation::WaitCondition(Handle)? (needs cfncompat|which context)/, 'engine-unsupported', () => 'WaitCondition types'],
  [/explicit AutoScalingGroupName.*AutoScalingReplacingUpdate/, 'engine-unsupported', () => 'ReplacingUpdate on a named Auto Scaling group'],
  [/has an explicit \w+ and is replaced with Auto Scaling group/, 'engine-unsupported', () => 'ReplacingUpdate dependent with an explicit name'],
  [/(resource|output) Condition \w+ depends on deploy-time values/, 'engine-unsupported', () => K_DEPLOY_COND],
  [/a deploy-time Fn::If (inside|in|on) /, 'engine-unsupported', m => 'deploy-time Fn::If ' + (/JSON document/.test(m) ? 'inside a JSON document' : 'in an unsupported position')],
  [/intrinsic Fn::If is not supported|CfnCondition .* is not supported|template section Conditions/, 'engine-unsupported', () => 'Conditions (Fn::If)'],
  [/intrinsic Fn::FindInMap is not supported|template section Mappings/, 'engine-unsupported', () => 'Mappings (Fn::FindInMap)'],
  [/Output .*\.Export is not supported/, 'engine-unsupported', () => 'cross-stack reference (Output Export / Fn::ImportValue)'],
  [/Fn::ImportValue \S+: no stack in this app exports it/, 'engine-unsupported', () => 'cross-stack: import of an export made outside the app'],
  [/cross-account references are not supported/, 'engine-unsupported', () => 'cross-account reference'],
  [/reading its outputs from another stack \(cross-stack reference\) is supported for/, 'engine-unsupported', () => 'cross-stack: producer backend other than local/s3'],
  [/intrinsic Fn::(ImportValue|GetStackOutput) is not supported/, 'engine-unsupported', m => 'cross-stack/region ' + m.match(/Fn::\w+/)?.[0]],
  [/TemplateRequiresCloudFormationBackend|AWS::CloudFormation::Stack|NestedStack/, 'engine-unsupported', () => 'nested stacks'],
  [/intrinsic (Fn::\w+) is not supported/, 'engine-unsupported', m => 'intrinsic ' + m.match(/intrinsic (Fn::\w+)/)[1]],
  [/template section (\w+)/, 'engine-unsupported', m => 'template section ' + m.match(/template section (\w+)/)[1]],
  [/docker image assets are not supported/, 'asset-docker-image', () => 'Docker image asset'],
  [/unresolved context lookups/, 'missing-context', m => 'context lookup: ' + (m.match(/lookups[^:]*: ?([^\n]{0,80})/)?.[1] ?? '')],
  [/Cannot set context after children have been added/, 'bridge-defect', () => 'hosted TerraformStack child breaks stack.node.setContext()'],
  [/There is already a Construct with name '[^']*' in Stack/, 'bridge-defect', () => 'hosted TerraformStack child id (= artifactId) collides with an app construct id'],
  [/\[cdktn-bridge\]/, 'bridge-refusal', m => 'bridge: ' + (m.match(/\[cdktn-bridge\][^\n]*/)?.[0] ?? '').replace(/\(at [^)]*\)/g, '').replace(/[A-Za-z0-9_-]+\/[\w./@-]+/g, '<path>').slice(0, 110)],
];

function classifyFailure(tfErr, frames) {
  const m = tfErr.message;
  for (const [re, group, key] of RULES) if (re.test(m)) return { group, key: key(m) };
  if (frames.some(f => /bridge\/(src|lib)\//.test(f))) return { group: 'bridge-defect', key: 'exception in bridge code: ' + m.split('\n')[0].slice(0, 110) };
  return { group: 'other', key: m.split('\n')[0].replace(/\(at [^)]*\)/g, '').slice(0, 110) };
}

function classifyBaselineFailure(err) {
  const m = err.message;
  if (/env var|must provide|must be set/i.test(m)) return { group: 'harness-limitation', key: 'app needs user-provided env var/resource (stock CFN synth fails too)' };
  if (/HostedZoneIdRequired|CERT_ARN/.test(m)) return { group: 'harness-limitation', key: 'app needs user-provided env var/resource (stock CFN synth fails too)' };
  return { group: 'harness-limitation', key: 'app fails with the stock CFN backend too: ' + m.split('\n').find(l => l.trim())?.trim().slice(0, 100) };
}

const SUPPORTED_FN = new Set(['Fn::Join', 'Fn::GetAZs', 'Fn::Sub', 'Fn::ToJsonString', 'Fn::Cidr', 'Fn::GetAtt', 'Fn::Base64', 'Fn::Select', 'Fn::Split', 'Fn::Length', 'Fn::Equals', 'Fn::And', 'Fn::Or', 'Fn::Not', 'Fn::Contains']);
const K_XSTACK = 'cross-stack reference (Output Export / Fn::ImportValue)';
const K_XREGION = 'cross-region reference (Fn::GetStackOutput)';
var K_DEPLOY_COND = 'resource/output Condition with deploy-time inputs';

/** static blockers of ONE stock-CFN stack template inventory: everything the bridge would refuse, not just the first throw */
function blockersOfInventory(inv, b) {
  for (const t of Object.keys(inv.types)) {
    if (/^Custom::|^AWS::CloudFormation::CustomResource$/.test(t)) continue;
    if (t === 'AWS::CloudFormation::Stack') b.add('nested stacks');
    else if (!BRIDGE_INDEX[t]) b.add('type:' + t);
  }
  // Conditions / Fn::If / Mappings are supported since the conditions round; a resource Condition stays a candidate
  // blocker (an error when its inputs are deploy-time, which a static scan cannot tell)
  for (const k of inv.resourceKeys) { if (k === 'UpdatePolicy' || k === 'CreationPolicy') b.add(k); if (k === 'Condition') b.add(K_DEPLOY_COND); }
  // Export / Fn::ImportValue / Fn::GetStackOutput are supported since the cross-stack round (terraform_remote_state);
  // what still fails (an export made outside the app, cross-account, an unsupported backend) shows as a recorded error
  if (process.env.COV_STATIC_XSTACK === '1') {
    if (inv.exports || inv.intrinsics.includes('Fn::ImportValue')) b.add(K_XSTACK);
    if (inv.intrinsics.includes('Fn::GetStackOutput')) b.add(K_XREGION);
  }
  if ((inv.ruleNames || []).some(n => n !== 'CheckBootstrapVersion')) b.add('template section Rules'); // CheckBootstrapVersion comes from the stock synthesizer only
  if (inv.sections.includes('Transform')) b.add('template section Transform');
  for (const f of inv.intrinsics) if (!SUPPORTED_FN.has(f) && !['Fn::If', 'Fn::FindInMap', 'Fn::ImportValue', 'Fn::GetStackOutput'].includes(f)) b.add('intrinsic ' + f);
}

/** returns {all, main, assertion}: blockers over all stacks, over the stacks under test only, over DeployAssert stacks only */
function staticSets(r) {
  const all = new Set(), main = new Set(), assertion = new Set();
  for (const inv of Object.values(r.cfnInventory || {})) { blockersOfInventory(inv, all); blockersOfInventory(inv, inv.assertion ? assertion : main); }
  if (r.cfnDockerImageAssets) { all.add('Docker image asset'); main.add('Docker image asset'); } // docker assets are per app manifest; attributed to the stack under test
  if (r.usesCfnInclude) { all.add('CfnInclude'); main.add('CfnInclude'); }
  return { all: [...all], main: [...main], assertion: [...assertion] };
}
const staticBlockers = r => staticSets(r).all;

/** is this raw error (uncaught, no shim record) attributable to the DeployAssert stack by its text */
const looksAssertion = m => /\(at [^)]*DeployAssert/.test(m) || /DeployAssert[^\n]*\)/.test(m.split('\n')[0]);
const ALIAS = { 'cross-stack/region Fn::ImportValue': K_XSTACK, 'cross-stack/region Fn::GetStackOutput': K_XREGION };

function classify(r) {
  const o = { id: r.id, module: r.module, file: r.file };
  const stacks = Object.values(r.stacks || {});
  o.cfnSynth = r.cfn.exit === 0;
  o.synth = r.tf.exit === 0 && stacks.length > 0;
  o.validate = o.synth && stacks.every(s => s.validate.ok);
  o.ms = { cfn: r.cfn.ms, tf: r.tf.ms, validate: stacks.reduce((a, s) => a + s.validate.ms, 0), total: r.totalMs };
  const ss = staticSets(r);
  o.staticBlockers = ss.all; o.staticMain = ss.main; o.staticAssertion = ss.assertion;
  o.resources = {};
  for (const s of stacks) for (const [t, n] of Object.entries({ ...s.resources })) o.resources[t] = (o.resources[t] || 0) + n;
  o.dataSources = {};
  for (const s of stacks) for (const [t, n] of Object.entries(s.data)) o.dataSources[t] = (o.dataSources[t] || 0) + n;
  o.stackCount = stacks.length;
  o.losses = Object.values(r.tf.report?.stacks || {}).flatMap(s => s.losses).map(l => l.replace(/\S*\/\S*|[A-Z][A-Za-z0-9]{12,}/g, '<x>').slice(0, 90));
  if (!o.cfnSynth) {
    Object.assign(o, { outcome: 'baseline-failure', stage: 'baseline', ...classifyBaselineFailure(r.cfn.error || { message: 'unknown' }) });
    if (r.cfn.timedOut) { o.group = 'harness-limitation'; o.key = 'timeout (stock CFN synth)'; }
  } else if (r.tf.timedOut) {
    Object.assign(o, { outcome: 'timeout', stage: 'synth', group: 'harness-limitation', key: 'timeout in bridge synth (>120 s)' });
  } else if (r.tf.exit !== 0) {
    const err = r.tf.error;
    const c = classifyFailure(err, err.frames || []);
    c.key = ALIAS[c.key] || c.key;
    const synthStage = (err.frames || []).some(f => /synthes|materialize|prepareApp|StackBridge|\bsynth\b/i.test(f));
    Object.assign(o, c, { outcome: 'synth-fail', stage: synthStage ? 'synth' : 'construct', error: { message: err.message.slice(0, 500), frames: (err.frames || []).slice(0, 5) } });
  } else if (!o.synth) {
    Object.assign(o, { outcome: 'synth-fail', stage: 'synth', group: 'bridge-defect', key: 'exit 0 but no stack emitted (deferred/empty)' });
  } else if (!o.validate) {
    const bad = stacks.flatMap(s => s.validate.diagnostics).filter(Boolean);
    const d = bad[0] || { summary: 'unknown' };
    Object.assign(o, { outcome: 'validate-fail', stage: 'validate', group: 'validate-error', key: `${d.summary}: ${(d.detail || '').split('\n')[0].slice(0, 100)}`, error: { message: JSON.stringify(bad.slice(0, 3)).slice(0, 700), frames: [] } });
  } else {
    Object.assign(o, { outcome: 'pass', stage: 'validate', group: 'pass', key: 'pass' });
  }
  finishApp(o, r, stacks);
  return o;
}

/** every recorded error classified (multi-error shim), whole-app vs stack-under-test view, blocker unions */
function finishApp(o, r, stacks) {
  const recorded = r.tf.report?.errors ?? [];
  o.errors = recorded.map(e => { const c = classifyFailure({ message: e.message }, e.frames || []); return { stack: e.stack, assertion: !!e.assertion, stage: e.stage, group: c.group, key: ALIAS[c.key] || c.key, message: e.message.slice(0, 300), frames: (e.frames || []).slice(0, 4) }; });
  if (!o.errors.length && o.outcome === 'synth-fail' && o.group) {
    // uncaught (construct-time) error: the shim does not see it; attribute by the construct path in the message
    o.errors = [{ stack: null, assertion: looksAssertion(r.tf.error?.message ?? ''), stage: o.stage, group: o.group, key: o.key, message: (r.tf.error?.message ?? '').slice(0, 300), frames: (r.tf.error?.frames ?? []).slice(0, 4), uncaught: true }];
  }
  o.firstErrorAssertion = o.errors.length ? o.errors[0].assertion : null;
  const mainStacks = stacks.filter(s => !s.assertion), assertStacks = stacks.filter(s => s.assertion);
  o.stacksEmitted = { main: mainStacks.length, assertion: assertStacks.length };
  // "pass if the DeployAssert stack is ignored": stock CFN ok, no error outside assertion stacks, >= 1 stack under test emitted and valid
  if (o.outcome === 'pass') o.passIgnoreAssertion = 'yes';
  else if (!o.cfnSynth) o.passIgnoreAssertion = 'baseline-failure';
  else if (o.outcome === 'validate-fail') o.passIgnoreAssertion = mainStacks.length && mainStacks.every(s => s.validate.ok) ? 'yes' : 'no';
  else if (o.errors.length && o.errors.every(e => e.assertion)) {
    if (o.errors.some(e => e.uncaught)) o.passIgnoreAssertion = 'indeterminate'; // construct-time failure in the assertion stack aborts the app before the stack under test synthesizes
    else o.passIgnoreAssertion = mainStacks.length && mainStacks.every(s => s.validate.ok) ? 'yes' : 'no';
  } else o.passIgnoreAssertion = 'no';
  // blocker unions: static (stock template) plus the keys of recorded errors that the static scan cannot see
  const runtime = o.errors.filter(e => !['pass'].includes(e.group)).map(e => e.key);
  o.blockersAll = [...new Set([...o.staticBlockers, ...runtime])];
  o.blockersMain = [...new Set([...o.staticMain, ...o.errors.filter(e => !e.assertion).map(e => e.key)])];
  o.firstKeyMain = (o.errors.find(e => !e.assertion) || {}).key || null;
}

function load(listFiles) {
  const ids = new Set();
  for (const lf of listFiles) for (const l of fs.readFileSync(lf, 'utf8').split('\n')) { const s = l.trim(); if (s && !s.startsWith('#')) ids.add(s.replace(/\.ts$/, '').replace(/\//g, '__')); }
  return [...ids];
}

if (require.main === module) {
  const lists = (process.argv[3] || '').split(',').filter(Boolean);
  const ids = lists.length ? load(lists) : fs.readdirSync(OUT);
  const res = [];
  const missing = [];
  for (const id of ids) {
    const f = path.join(OUT, id, 'result.json');
    if (!fs.existsSync(f)) { missing.push(id); continue; }
    res.push(classify(JSON.parse(fs.readFileSync(f, 'utf8'))));
  }
  const jf = process.argv.indexOf('--json');
  if (jf > 0) fs.writeFileSync(process.argv[jf + 1], JSON.stringify({ apps: res, missing }, null, 1));
  console.log(`classified ${res.length}, missing result ${missing.length}`);
}
module.exports = { classify, staticBlockers, staticSets };
