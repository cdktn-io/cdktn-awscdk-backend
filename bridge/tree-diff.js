// node tree-diff.js <old tree.json> <new tree.json> [cfn tree.json]
// Paths only in old / only in new; with a CFN tree, whether the new tree has the same paths as the stock one.
const fs = require('fs');
const paths = f => {
  const out = new Set();
  const walk = (n, p) => { for (const [k, v] of Object.entries(n.children || {})) { out.add(`${p}/${k}`); walk(v, `${p}/${k}`); } };
  walk(JSON.parse(fs.readFileSync(f, 'utf8')).tree, '');
  return out;
};
const [a, b, c] = process.argv.slice(2).map(paths);
const only = (x, y) => [...x].filter(p => !y.has(p));
const r = { onlyOld: only(a, b), onlyNew: only(b, a) };
if (c) { r.newVsCfn = { onlyNew: only(b, c), onlyCfn: only(c, b) }; }
console.log(JSON.stringify(r));
