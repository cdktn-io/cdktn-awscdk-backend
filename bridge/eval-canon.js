// Usage:
//   node eval-canon.js build <dir> canon-diff/new/*.json  — writes <dir>/main.tf.json: every differing string attribute
//     (old vs new) as locals, each resource/data reference replaced by a variable (a `.names` reference by a list), the
//     cfncompat provider declared so provider functions evaluate for real; <dir>/c.txt is the console expression.
//   node eval-canon.js check <dir> <console output file> — for each pair: `old == new` as evaluated by the tool; when
//     false and both are JSON documents, whether they are equal as JSON values up to the order of lists that hold the
//     same elements (multiset), and which lists were reordered (old vs new).
const fs = require('fs');
const path = require('path');
const [mode, dir, ...rest] = process.argv.slice(2);
const REF = /\b(?:data\.[a-z0-9_]+\.[A-Za-z0-9_-]+\.[a-z0-9_]+|(?:awscc|cfncompat|terraform)_[a-z0-9_]+\.[A-Za-z0-9_-]+\.[a-z0-9_]+)\b/g;
if (mode === 'build') {
  const refs = new Map();
  const vname = r => { if (!refs.has(r)) refs.set(r, `r${refs.size}`); return `var.${refs.get(r)}`; };
  const locals = {}; const keys = {};
  let i = 0;
  for (const f of rest) {
    for (const d of JSON.parse(fs.readFileSync(f, 'utf8'))) {
      if (typeof d.old !== 'string' || typeof d.new !== 'string') { throw new Error(`non-string diff ${f} ${d.block}${d.path}`); }
      const k = `d${i++}`;
      locals[`${k}_old`] = d.old.replace(REF, vname);
      locals[`${k}_new`] = d.new.replace(REF, vname);
      keys[k] = `${path.basename(f, '.json')} ${d.block}${d.path}`;
    }
  }
  const variable = Object.fromEntries([...refs].map(([r, v]) => [v, r.endsWith('.names')
    ? { type: 'list(string)', default: [`${v}-a`, `${v}-b`, `${v}-c`] } : { type: 'string', default: `${v}-value` }]));
  locals.pairs = Object.fromEntries(Object.keys(keys).map(k => [k, { old: `\${local.${k}_old}`, new: `\${local.${k}_new}`, eq: `\${local.${k}_old == local.${k}_new}` }]));
  const terraform = { required_providers: { cfncompat: { source: 'cdktn-io/cfncompat', version: '0.4.0-dev' } } };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'main.tf.json'), JSON.stringify({ terraform, variable, locals }, null, 1));
  fs.writeFileSync(path.join(dir, 'keys.json'), JSON.stringify(keys, null, 1));
  fs.writeFileSync(path.join(dir, 'c.txt'), 'jsonencode(local.pairs)\n');
  console.log(`${i} pairs, ${refs.size} references`);
} else {
  const keys = JSON.parse(fs.readFileSync(path.join(dir, 'keys.json'), 'utf8'));
  const pairs = JSON.parse(JSON.parse(fs.readFileSync(rest[0], 'utf8').trim()));
  const reorders = [];
  // equal up to the order of lists with the same multiset of elements; records each such list
  const eqUpToOrder = (a, b, at) => {
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      if (a.every((x, j) => eqUpToOrder(x, b[j], `${at}[${j}]`))) return true;
      const sa = a.map(x => JSON.stringify(x)).sort(); const sb = b.map(x => JSON.stringify(x)).sort();
      if (sa.join('\u0000') !== sb.join('\u0000')) return false;
      reorders.push({ at, old: a, new: b });
      return true;
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const ka = Object.keys(a).sort(); const kb = Object.keys(b).sort();
      return ka.join() === kb.join() && ka.every(k => eqUpToOrder(a[k], b[k], `${at}.${k}`));
    }
    return a === b;
  };
  const parse = s => { try { return { ok: true, v: JSON.parse(s) }; } catch { return { ok: false }; } };
  let eq = 0, eqJson = 0, eqOrder = 0, bad = 0;
  for (const [k, p] of Object.entries(pairs)) {
    const before = reorders.length;
    let verdict;
    if (p.eq) { verdict = 'EQUAL'; eq++; } else {
      const a = parse(p.old); const b = parse(p.new);
      if (a.ok && b.ok && JSON.stringify(a.v) !== undefined && eqUpToOrder(a.v, b.v, '$')) {
        if (reorders.length === before) { verdict = 'EQUAL-JSON (bytes differ only)'; eqJson++; } else { verdict = 'EQUAL-JSON up to list order'; eqOrder++; }
      } else { verdict = 'DIFFERENT'; bad++; }
    }
    console.log(`${k} ${keys[k]}: ${verdict}`);
    for (const r of reorders.slice(before)) console.log(`    reordered ${r.at}: ${JSON.stringify(r.old)} -> ${JSON.stringify(r.new)}`);
  }
  console.log(`total ${Object.keys(pairs).length}: equal ${eq}, equal JSON (bytes) ${eqJson}, equal JSON up to list order ${eqOrder}, different ${bad}`);
}
