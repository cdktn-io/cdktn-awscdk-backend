/**
 * What exists in the emulator's services, read through each owning service's own API (never Cloud Control):
 * one list per real type (real-types.json `inventory`) plus IAM roles, which tests pre-create as stand-ins.
 * Used three ways by run.js: a baseline before apply, a visibility check after apply (every real resource in state
 * shows up in its service), and a leftover check after destroy (nothing new remains).
 */
const { aws } = require('./sh');
const { REAL } = require('./guard');

const EXTRA = { 'IAM roles (service API)': ['iam', 'list-roles', '--query', 'Roles[].RoleName'] };

function list(env, args) {
  if (!Array.isArray(args)) return require('./inventory-listers').runLister(args.lister, env, args.regionArgs || []);
  const r = aws(env, [...args, '--output', 'json']);
  if (r.code !== 0) return { error: r.out.trim().split('\n').slice(-1)[0] };
  const v = JSON.parse(r.stdout || 'null');
  return { items: (Array.isArray(v) ? v : []).filter(x => typeof x === 'string').sort() };
}

/** services whose listing is account-wide; listing them once per region would count every item again */
const GLOBAL = new Set(['iam', 's3api', 'route53']);

/** regional lists run once per region; items outside the default region are prefixed with theirs */
function listAll(env, args, regions) {
  const first = list(env, args);
  const service = Array.isArray(args) ? args[0] : args.service;
  if (first.error || GLOBAL.has(service)) return first;
  const items = [...first.items];
  for (const r of regions) {
    if (r === env.AWS_REGION || r === env.AWS_DEFAULT_REGION) continue;
    const x = list(env, Array.isArray(args) ? [...args, '--region', r] : { ...args, regionArgs: ['--region', r] });
    if (x.error) return x;
    items.push(...x.items.map(i => `${r}:${i}`));
  }
  return { items: items.sort() };
}

/** `regions`: every provider region the stacks under test use (run.js reads them from the synthesized JSON) */
function snapshot(env, regions = []) {
  const snap = {};
  for (const [cfn, t] of Object.entries(REAL.types)) if (t.inventory) snap[cfn] = listAll(env, t.inventory, regions);
  for (const [k, args] of Object.entries(EXTRA)) snap[k] = listAll(env, args, regions);
  return snap;
}

/** provider regions named in a synthesized stack file (awscc and aws provider blocks, aliases included) */
function providerRegions(tfJson) {
  const out = new Set();
  for (const blocks of Object.values((tfJson && tfJson.provider) || {}))
    for (const b of [].concat(blocks)) if (b && typeof b.region === 'string' && /^[a-z]{2}(-[a-z]+)+-\d$/.test(b.region)) out.add(b.region);
  return [...out];
}

/** items in `after` not in `before`, per key; an inventory call that failed is reported, never treated as empty */
function added(before, after) {
  const out = {};
  for (const [k, a] of Object.entries(after)) {
    if (a.error) { out[k] = [`<inventory failed: ${a.error}>`]; continue; }
    const b = new Set((before[k] && before[k].items) || []);
    const n = a.items.filter(x => !b.has(x));
    if (n.length) out[k] = n;
  }
  return out;
}

module.exports = { snapshot, added, providerRegions };
