// Usage: node eval-canon-probes.js build <cases.json> <dir> | check <cases.json> <console output>
// build: locals.vals = every rendered string with each reference `x.y.attr` swapped for a variable whose value is
// ATTR (upper case); the cfncompat provider is declared so provider functions run. check: compares with expected.
const fs = require('fs');
const path = require('path');
const [mode, file, arg] = process.argv.slice(2);
const cases = JSON.parse(fs.readFileSync(file, 'utf8'));
const REF = /\b(?:data\.[a-z0-9_]+\.[A-Za-z0-9_-]+\.[a-z0-9_]+|(?:awscc|cfncompat|terraform)_[a-z0-9_]+\.[A-Za-z0-9_-]+\.[a-z0-9_]+)\b/g;
if (mode === 'build') {
  const refs = new Map();
  const vname = r => { if (!refs.has(r)) refs.set(r, `r${refs.size}`); return `var.${refs.get(r)}`; };
  // one config per case (a case that does not parse must not hide the others); <dir>/base only declares the provider
  const terraform = { required_providers: { cfncompat: { source: 'cdktn-io/cfncompat', version: '0.4.0-dev' } } };
  fs.mkdirSync(path.join(arg, 'base'), { recursive: true });
  fs.writeFileSync(path.join(arg, 'base', 'main.tf.json'), JSON.stringify({ terraform }));
  cases.forEach((c, i) => {
    if (typeof c.rendered !== 'string') return;
    refs.clear();
    const v = c.rendered.replace(REF, vname);
    const variable = Object.fromEntries([...refs].map(([r, n]) => [n, { type: 'string', default: r.split('.').pop().toUpperCase() }]));
    fs.mkdirSync(path.join(arg, `c${i}`), { recursive: true });
    fs.writeFileSync(path.join(arg, `c${i}`, 'main.tf.json'), JSON.stringify({ terraform, ...(refs.size ? { variable } : {}), locals: { v } }, null, 1));
  });
} else {
  // arg: directory holding c<i>.out (console output of `jsonencode(local.v)` per case)
  let pass = 0;
  cases.forEach((c, i) => {
    let g;
    try { g = JSON.parse(JSON.parse(fs.readFileSync(path.join(arg, `c${i}.out`), 'utf8').trim())); } catch { g = '<did not evaluate>'; }
    let ok;
    if (typeof c.rendered !== 'string') ok = false;
    else if (c.kind === 'json') { try { ok = JSON.stringify(sortKeys(JSON.parse(g))) === JSON.stringify(sortKeys(JSON.parse(c.expected))); } catch { ok = false; } }
    else ok = g === c.expected;
    if (ok) pass++;
    const show = c.kind === 'base64' && typeof g === 'string' ? `base64 of ${JSON.stringify(Buffer.from(g, 'base64').toString('utf8'))}` : JSON.stringify(g);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${c.name}: rendered ${JSON.stringify(c.rendered)}${ok ? '' : `\n      got ${show}\n      want ${JSON.stringify(c.kind === 'base64' ? Buffer.from(c.expected, 'base64').toString('utf8') : c.expected)}`}`);
  });
  console.log(`${pass}/${cases.length} pass`);
}
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])]));
  return v;
}
