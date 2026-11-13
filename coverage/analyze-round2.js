/**
 * node analyze-round2.js <all.json> <old all.json>  -> JSON on stdout
 * For each round-2 target (token map key, Events::Rule Ref, GivenStageConstruct, FlowLog property): the apps whose old
 * first error it was and what they do now; then the first-error ranking of the baseline-OK apps that do not pass
 * (token numbers, stage paths and missing types grouped, as analyze-dockerassets.js).
 */
const path = require('path');
const [allF, oldF] = process.argv.slice(2);
const all = require(path.resolve(allF)).apps;
const old = require(path.resolve(oldF)).apps;
const byId = Object.fromEntries(all.map(a => [a.id, a]));
const pass = a => a && a.synth && a.validate;
const key = a => {
  const k = String(a.firstKeyMain ?? a.key ?? '?');
  if (k.startsWith('type:')) { return 'CloudFormation type absent from awscc'; }
  return k.replace(/\$\{Token\[[^\]]+\]\}/g, '${Token}').replace(/«[^»]+»\s*/, '').replace(/\('[^']+'\)/g, "('<stage>')").replace(/<path> \([A-Za-z0-9]+\)/, '<path> (<lid>)').slice(0, 90);
};
const TARGETS = {
  'token map key': k => /is used as the key in a map/.test(k),
  'Events::Rule Ref': k => /Ref on AWS::Events::Rule/.test(k),
  GivenStageConstruct: k => /GivenStageConstruct|should contain at least one Stack/.test(k),
  'FlowLog DestinationOptions': k => /AWS::EC2::FlowLog/.test(k),
};
const targets = {};
for (const [name, test] of Object.entries(TARGETS)) {
  const was = old.filter(a => a.cfnSynth && !pass(a) && test(String(a.firstKeyMain ?? a.key ?? '')));
  const t = targets[name] = { total: was.length, pass: 0, now: {} };
  for (const a of was) { const b = byId[a.id]; if (pass(b)) { t.pass++; } else { (t.now[key(b)] ??= []).push(a.id); } }
}
const rank = {};
for (const a of all.filter(a => a.cfnSynth && !pass(a))) { rank[key(a)] = (rank[key(a)] ?? 0) + 1; }
console.log(JSON.stringify({ targets, firstErrorRanking: Object.entries(rank).sort((x, y) => y[1] - x[1]) }, null, 1));
