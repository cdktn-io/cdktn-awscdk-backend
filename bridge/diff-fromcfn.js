// Usage: node diff-fromcfn.js <baselineDir> <newDir> — per-block deep diff of every cdk.tf.json (resource by resource).
// Prints JSON: [{block, path, old, new}] ; ignores the cdktn version stamp in "//".
const fs = require('fs');
const path = require('path');
const [a, b] = process.argv.slice(2);
const stacks = d => fs.readdirSync(path.join(d, 'terraform', 'stacks'));
const load = (d, s) => JSON.parse(fs.readFileSync(path.join(d, 'terraform', 'stacks', s, 'cdk.tf.json'), 'utf8'));
const out = [];
function walk(x, y, at, block) {
  if (JSON.stringify(x) === JSON.stringify(y)) return;
  if (x && y && typeof x === 'object' && typeof y === 'object' && Array.isArray(x) === Array.isArray(y)) {
    const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
    for (const k of keys) walk(x[k], y[k], `${at}.${k}`, block);
    return;
  }
  out.push({ block, path: at, old: x, new: y });
}
for (const s of stacks(a)) {
  const x = load(a, s); const y = load(b, s);
  delete x['//']; delete y['//'];
  for (const sec of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (sec === 'resource' || sec === 'data') {
      const types = new Set([...Object.keys(x[sec] ?? {}), ...Object.keys(y[sec] ?? {})]);
      for (const t of types) {
        const names = new Set([...Object.keys(x[sec]?.[t] ?? {}), ...Object.keys(y[sec]?.[t] ?? {})]);
        for (const n of names) {
          const bx = x[sec]?.[t]?.[n]; const by = y[sec]?.[t]?.[n];
          if (bx) delete bx['//']; if (by) delete by['//'];
          walk(bx, by, '', `${sec === 'data' ? 'data.' : ''}${t}.${n}`);
        }
      }
    } else walk(x[sec], y[sec], '', sec);
  }
}
console.log(JSON.stringify(out, null, 1));
