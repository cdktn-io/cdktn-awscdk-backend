/**
 * Honesty guard. The emulator stores a Cloud Control type it does not implement as an empty record and reports
 * SUCCESS, so an apply can be green while nothing exists. After every apply, each resource in state must be:
 *   - an awscc type whose CloudFormation type is in real-types.json (the pinned emulator's real list), or
 *   - a non-Cloud-Control type listed there with a reason (cfncompat_custom_resource, terraform_data, data sources), or
 *   - a fake the test declares by address, with a reason.
 * Anything else fails the run. CLI: node guard.js <state.json from `terraform show -json`> [fakes.json]
 */
const fs = require('fs');
const path = require('path');

const REAL = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'real-types.json'), 'utf8'));
// the cdktn patch image adds the types it makes real; never for the stock pin (lib/image.js)
const { overlay } = require('./image').selected();
if (overlay) {
  const extra = JSON.parse(fs.readFileSync(overlay, 'utf8'));
  for (const cfn of Object.keys(extra.types)) if (REAL.types[cfn]) throw new Error(`${overlay}: ${cfn} is already in real-types.json`);
  Object.assign(REAL.types, extra.types);
  REAL.emulatorVersion = extra.emulatorVersion;
}
const TF_TO_CFN = Object.fromEntries(Object.entries(REAL.types).map(([cfn, t]) => [t.tf, cfn]));

/** every resource of a `terraform show -json` / `tofu show -json` document, child modules included */
function stateResources(doc) {
  const out = [];
  const walk = m => {
    if (!m) return;
    for (const r of m.resources || []) out.push({ address: r.address, mode: r.mode, type: r.type });
    for (const c of m.child_modules || []) walk(c);
  };
  walk(doc && doc.values && doc.values.root_module);
  return out;
}

/** `awscc_iam_role.*` matches every instance of the type; otherwise exact address (index suffixes included) */
function fakeFor(address, fakes) {
  return fakes.find(f => {
    if (f.address.endsWith('.*')) return address.startsWith(f.address.slice(0, -1));
    return address === f.address || address.startsWith(f.address + '[');
  });
}

/**
 * @param doc   state as `show -json` prints it
 * @param fakes [{ address, reason }] declared by the test
 * @returns { ok, real, faked, local, violations, unusedFakes }
 */
function checkState(doc, fakes = []) {
  for (const f of fakes) {
    if (!f.address || !f.reason) throw new Error(`a declared fake needs an address and a reason: ${JSON.stringify(f)}`);
  }
  const res = { real: [], faked: [], local: [], violations: [] };
  const used = new Set();
  for (const r of stateResources(doc)) {
    const fake = fakeFor(r.address, fakes);
    if (fake) { used.add(fake); res.faked.push({ address: r.address, reason: fake.reason }); continue; }
    if (r.type.startsWith('awscc_')) {
      const cfn = TF_TO_CFN[r.type];
      if (cfn) res.real.push({ address: r.address, cfnType: cfn });
      else res.violations.push({ address: r.address, type: r.type, why: `not a real Cloud Control type in emulator ${REAL.emulatorVersion} (stored as an empty record): declare it as a fake or drop the test` });
      continue;
    }
    const known = REAL.nonCloudControl[r.mode === 'data' ? 'data' : 'managed'][r.type];
    if (known) res.local.push({ address: r.address, reason: known });
    else res.violations.push({ address: r.address, type: r.type, why: 'type not classified in real-types.json nonCloudControl' });
  }
  res.unusedFakes = fakes.filter(f => !used.has(f)).map(f => f.address);
  res.ok = res.violations.length === 0;
  return res;
}

module.exports = { checkState, stateResources, REAL, TF_TO_CFN };

if (require.main === module) {
  const [stateFile, fakesFile] = process.argv.slice(2);
  const r = checkState(JSON.parse(fs.readFileSync(stateFile, 'utf8')), fakesFile ? JSON.parse(fs.readFileSync(fakesFile, 'utf8')) : []);
  console.log(JSON.stringify(r, null, 1));
  process.exit(r.ok ? 0 : 1);
}
