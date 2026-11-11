// Usage: node eval-conditions.js build <cases.json> <dir> | check <cases.json> <dir>
// build: one config per case: the stack's parameter variables and locals (conditions, mappings) plus local.v = the
// rendered attribute, every resource/data reference `x.y.attr` swapped for a variable named `attr`; the cfncompat
// provider is declared so provider functions run. Each assignment of a case is one `console` run (-var flags, written
// to <dir>/c<i>/args<j>). check: compares `jsonencode(local.v)` with the CloudFormation-expected value.
const fs = require('fs');
const path = require('path');
const [mode, file, dir] = process.argv.slice(2);
const cases = JSON.parse(fs.readFileSync(file, 'utf8'));
const REF = /\b(?:data\.[a-z0-9_]+\.[A-Za-z0-9_-]+\.[a-z0-9_]+|(?:awscc|cfncompat|terraform)_[a-z0-9_]+\.[A-Za-z0-9_-]+\.[a-z0-9_]+)\b/g;
const terraform = { required_providers: { cfncompat: { source: 'cdktn-io/cfncompat', version: '0.4.0-dev' } } };
const swap = (v, refs) => (typeof v === 'string' ? v.replace(REF, r => { const n = r.split('.').pop(); refs.add(n); return `var.${n}`; })
  : Array.isArray(v) ? v.map(x => swap(x, refs)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x, refs)])) : v);
if (mode === 'build') {
  fs.mkdirSync(path.join(dir, 'base'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'base', 'main.tf.json'), JSON.stringify({ terraform }));
  cases.forEach((c, i) => {
    const refs = new Set();
    const locals = { ...swap(c.tf.locals ?? {}, refs), v: swap(c.expr, refs) };
    const variable = { ...(c.tf.variable ?? {}) };
    for (const r of refs) { variable[r] = { type: 'string', default: r.toUpperCase() }; }
    const d = path.join(dir, `c${i}`);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'main.tf.json'), JSON.stringify({ terraform, ...(Object.keys(variable).length ? { variable } : {}), locals }, null, 1));
    c.assigns.forEach((a, j) => fs.writeFileSync(path.join(d, `args${j}`), Object.entries(a.vars).map(([k, v]) => `-var=${k}=${v}`).join('\n')));
  });
} else {
  let pass = 0, total = 0;
  cases.forEach((c, i) => c.assigns.forEach((a, j) => {
    total++;
    let g;
    try { g = JSON.parse(JSON.parse(fs.readFileSync(path.join(dir, `c${i}_${j}.out`), 'utf8').trim())); } catch { g = `<did not evaluate: ${fs.readFileSync(path.join(dir, `c${i}_${j}.err`), 'utf8').split('\n').filter(Boolean).slice(0, 3).join(' | ')}>`; }
    const ok = JSON.stringify(sortKeys(g)) === JSON.stringify(sortKeys(a.expect));
    if (ok) pass++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${c.name} ${JSON.stringify(a.vars)} -> ${JSON.stringify(g)}${ok ? '' : `   want ${JSON.stringify(a.expect)}`}`);
  }));
  console.log(`${pass}/${total} pass`);
}
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])]));
  return v;
}
