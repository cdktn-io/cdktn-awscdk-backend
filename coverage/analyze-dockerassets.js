/**
 * node analyze-dockerassets.js <out-dir> <all.json> <old all.json>  -> JSON on stdout
 * For every app whose bridge run wrote an asset manifest with dockerImages: compares each manifest's `dockerImages` with
 * the stock (cfn.out) manifest of the same name, ignoring the fields the bridge leaves out (assume-role fields) and the
 * destination key's hash suffix, which hashes them. Also: what the apps whose old first error was a Docker image asset
 * do now, and the first-error ranking of the baseline-OK apps that do not pass (token numbers and missing types grouped).
 */
const fs = require('fs');
const path = require('path');
const [outDir, allF, oldF] = process.argv.slice(2);
const ROLE = ['assumeRoleArn', 'assumeRoleExternalId', 'assumeRoleAdditionalOptions'];
const norm = m => Object.fromEntries(Object.entries(m.dockerImages ?? {}).map(([id, e]) => [id, { ...e,
  destinations: Object.fromEntries(Object.entries(e.destinations).map(([k, d]) => [k.replace(/-[0-9a-f]{8}$/, ''),
    Object.fromEntries(Object.entries(d).filter(([f]) => !ROLE.includes(f)))])) }]));

const manifests = { apps: 0, manifests: 0, images: 0, equal: 0, differ: [], stockOnlyFields: {}, sources: {} };
for (const app of fs.readdirSync(outDir).sort()) {
  const tf = path.join(outDir, app, 'cdk.out');
  const cfn = path.join(outDir, app, 'cfn.out');
  if (!fs.existsSync(tf)) { continue; }
  let seen = false;
  for (const f of fs.readdirSync(tf).filter(x => x.endsWith('.assets.json'))) {
    const mine = JSON.parse(fs.readFileSync(path.join(tf, f), 'utf8'));
    if (!Object.keys(mine.dockerImages ?? {}).length) { continue; }
    seen = true; manifests.manifests++;
    manifests.images += Object.keys(mine.dockerImages).length;
    for (const e of Object.values(mine.dockerImages)) { const k = e.source.executable ? 'executable' : 'directory'; manifests.sources[k] = (manifests.sources[k] ?? 0) + 1; }
    const sf = path.join(cfn, f);
    if (!fs.existsSync(sf)) { manifests.differ.push({ app, file: f, why: 'no stock manifest' }); continue; }
    const stock = JSON.parse(fs.readFileSync(sf, 'utf8'));
    for (const e of Object.values(stock.dockerImages ?? {})) {
      for (const d of Object.values(e.destinations)) { for (const k of Object.keys(d)) { if (ROLE.includes(k)) { manifests.stockOnlyFields[k] = (manifests.stockOnlyFields[k] ?? 0) + 1; } } }
    }
    if (JSON.stringify(norm(mine)) === JSON.stringify(norm(stock))) { manifests.equal++; } else { manifests.differ.push({ app, file: f }); }
  }
  if (seen) { manifests.apps++; }
}

const all = require(path.resolve(allF)).apps;
const old = require(path.resolve(oldF)).apps;
const byId = Object.fromEntries(all.map(a => [a.id, a]));
const pass = a => a && a.synth && a.validate;
const key = a => {
  const k = String(a.firstKeyMain ?? a.key ?? '?');
  if (k.startsWith('type:')) { return 'CloudFormation type absent from awscc'; }
  return k.replace(/\$\{Token\[TOKEN\.\d+\]\}/g, '${Token}').replace(/«[^»]+»\s*/, '').slice(0, 90);
};
const docker = old.filter(a => a.firstKeyMain === 'Docker image asset' || /docker image assets are not supported/.test(String(a.error)));
const now = { total: docker.length, pass: 0, other: {} };
for (const a of docker) { const b = byId[a.id]; if (pass(b)) { now.pass++; } else { (now.other[key(b)] ??= []).push(a.id); } }
const rank = {};
for (const a of all.filter(a => a.cfnSynth && !pass(a))) { rank[key(a)] = (rank[key(a)] ?? 0) + 1; }
const ranking = Object.entries(rank).sort((x, y) => y[1] - x[1]);
console.log(JSON.stringify({ manifests, dockerFirstErrorApps: now, firstErrorRanking: ranking }, null, 1));
