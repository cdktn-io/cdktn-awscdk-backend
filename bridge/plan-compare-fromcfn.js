// Usage: node plan-compare-fromcfn.js <baseline plan.json> <new plan.json> — compares resource_changes[].change.after
// and after_unknown per address. Prints counts and differing addresses/attributes only (never values: they hold the account id).
const fs = require('fs');
const [a, b] = process.argv.slice(2).map(f => JSON.parse(fs.readFileSync(f, 'utf8')));
const idx = p => Object.fromEntries(p.resource_changes.map(r => [r.address, r.change]));
const x = idx(a); const y = idx(b);
const diffs = [];
let attrs = 0;
for (const addr of new Set([...Object.keys(x), ...Object.keys(y)])) {
  if (!x[addr] || !y[addr]) { diffs.push(`${addr}: only in ${x[addr] ? 'baseline' : 'new'}`); continue; }
  for (const k of new Set([...Object.keys(x[addr].after ?? {}), ...Object.keys(y[addr].after ?? {})])) {
    attrs++;
    if (JSON.stringify(x[addr].after?.[k]) !== JSON.stringify(y[addr].after?.[k])) diffs.push(`${addr}.${k}: after differs`);
    if (JSON.stringify(x[addr].after_unknown?.[k]) !== JSON.stringify(y[addr].after_unknown?.[k])) diffs.push(`${addr}.${k}: unknown-ness differs`);
  }
}
console.log(`${Object.keys(y).length} resources, ${attrs} attributes compared, ${diffs.length} differences`);
diffs.forEach(d => console.log('  ' + d));
