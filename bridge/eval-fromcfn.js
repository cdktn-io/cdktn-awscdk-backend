// Usage: node eval-fromcfn.js <outdir> fromcfn-diff/*.json — builds a Terraform JSON config that evaluates every
// differing attribute (baseline vs fromCfn) with each resource/data reference replaced by a string variable,
// so `terraform console` / `tofu console` can compare the values (local.cmp: key -> old == new).
const fs = require('fs');
const path = require('path');
const [outdir, ...files] = process.argv.slice(2);
const REF = /\b(?:data\.[a-z0-9_]+\.[A-Za-z0-9_-]+\.[a-z0-9_]+|awscc_[a-z0-9_]+\.[A-Za-z0-9_-]+\.[a-z0-9_]+)\b/g;
const refs = new Map();
const vname = r => { if (!refs.has(r)) refs.set(r, `r${refs.size}`); return `var.${refs.get(r)}`; };
const locals = {}; const cmp = {};
let i = 0;
for (const f of files) {
  for (const d of JSON.parse(fs.readFileSync(f, 'utf8'))) {
    if (typeof d.old !== 'string' || typeof d.new !== 'string') { throw new Error(`non-string diff ${f} ${d.block}${d.path}`); }
    const k = `d${i++}`;
    locals[`${k}_old`] = d.old.replace(REF, vname);
    locals[`${k}_new`] = d.new.replace(REF, vname);
    cmp[`${k} ${path.basename(f, '.json')} ${d.block}${d.path}`] = `\${local.${k}_old == local.${k}_new}`;
  }
}
const variable = Object.fromEntries([...refs].map(([r, v]) => [v, { type: 'string', default: `${v}-value` }]));
locals.cmp = cmp;
fs.mkdirSync(outdir, { recursive: true });
fs.writeFileSync(path.join(outdir, 'main.tf.json'), JSON.stringify({ variable, locals }, null, 1));
console.log(`${i} pairs, ${refs.size} references`);
