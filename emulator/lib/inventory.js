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
  const r = aws(env, [...args, '--output', 'json']);
  if (r.code !== 0) return { error: r.out.trim().split('\n').slice(-1)[0] };
  const v = JSON.parse(r.stdout || 'null');
  return { items: (Array.isArray(v) ? v : []).filter(x => typeof x === 'string').sort() };
}

function snapshot(env) {
  const snap = {};
  for (const [cfn, t] of Object.entries(REAL.types)) if (t.inventory) snap[cfn] = list(env, t.inventory);
  for (const [k, args] of Object.entries(EXTRA)) snap[k] = list(env, args);
  return snap;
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

module.exports = { snapshot, added };
