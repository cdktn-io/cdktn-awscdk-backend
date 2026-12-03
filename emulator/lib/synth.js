/**
 * Synthesis through the bridge, three ways: a showcase app (bridge/run.ts), one of the tier's apps
 * (emulator/apps/*.ts) and an upstream integ app through the coverage harness (the round-3 sweep's context).
 * Each returns the cloud assembly dir; stacks are in <dir>/terraform/stacks, asset manifests in <dir>/*.assets.json.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { run } = require('./sh');

const ROOT = path.resolve(__dirname, '..', '..');
const BRIDGE = path.join(ROOT, 'bridge');
let nodeBin;
const node = () => nodeBin ??= execFileSync('mise', ['x', 'node@22', '--', 'which', 'node'], { encoding: 'utf8' }).trim();

function synthEnv(extra = {}) {
  const env = { ...process.env, ...extra, TSX_TSCONFIG_PATH: path.join(BRIDGE, 'tsconfig.json'), NODE_OPTIONS: '--use-system-ca --max-old-space-size=8192' };
  // synth never needs AWS: strip whatever points at the emulator so nothing can be looked up
  for (const k of Object.keys(env)) if (/^AWS_/.test(k)) delete env[k];
  return env;
}

function check(r, what, logFile) {
  if (r.code !== 0) throw Object.assign(new Error(`synth failed (${what}): ${r.out.trim().split('\n').filter(l => /Error/.test(l))[0] || r.out.trim().split('\n').slice(-1)[0]}`), { stage: 'synth', logFile });
}

function showcase(app, variant, outDir, logFile) {
  const tsx = require.resolve('tsx/cjs', { paths: [BRIDGE] });
  const r = run(node(), ['--preserve-symlinks', '-r', tsx, 'run.ts', app, 'tf', outDir, variant], { cwd: BRIDGE, env: synthEnv(), logFile });
  check(r, `showcase ${app}`, logFile);
  return outDir;
}

function tierApp(file, args, outDir, logFile, env = {}) {
  const tsx = require.resolve('tsx/cjs', { paths: [BRIDGE] });
  fs.rmSync(outDir, { recursive: true, force: true });
  const r = run(node(), ['--preserve-symlinks', '-r', tsx, '-r', path.join(__dirname, 'preload.js'), path.resolve(__dirname, '..', 'apps', file), outDir, ...args],
    { cwd: BRIDGE, env: synthEnv(env), logFile });
  check(r, file, logFile);
  return outDir;
}

/** coverage/harness.js on one app (stock + bridge synth + validate); needs COV_FORK. */
function corpus(id, file, workDir, logFile) {
  if (!process.env.COV_FORK) throw Object.assign(new Error('set COV_FORK to the aws-cdk fork checkout'), { stage: 'synth' });
  const list = path.join(workDir, 'list.txt');
  fs.writeFileSync(list, file + '\n');
  const out = path.join(workDir, 'harness');
  const r = run(node(), [path.join(ROOT, 'coverage', 'harness.js'), '--list', list, '--out', out, '-j', '1', '--timeout', '180', '--force', '--keep-assets'],
    { cwd: path.join(ROOT, 'coverage'), env: synthEnv({ NODE_PATH: process.env.NODE_PATH || path.join(process.env.COV_FORK, 'node_modules'), PLUGIN_DIR: process.env.T1_PLUGIN_DIR }), logFile, timeoutMs: 600000 });
  const res = path.join(out, id, 'result.json');
  if (r.code !== 0 || !fs.existsSync(res)) check({ code: 1, out: r.out }, id, logFile);
  const j = JSON.parse(fs.readFileSync(res, 'utf8'));
  if (j.tf.exit !== 0) throw Object.assign(new Error(`synth failed (${id}): ${(j.tf.error && j.tf.error.message || '').split('\n')[0]}`), { stage: 'synth' });
  return path.join(out, id, 'cdk.out');
}

/** stack names in apply order (dependencies first), from the Terraform manifest */
function stackOrder(asmDir) {
  const m = JSON.parse(fs.readFileSync(path.join(asmDir, 'terraform', 'manifest.json'), 'utf8')).stacks;
  const byPath = Object.fromEntries(Object.values(m).map(s => [s.constructPath, s.name]));
  const order = []; const seen = new Set();
  const visit = (n, trail = []) => {
    if (seen.has(n)) return;
    if (trail.includes(n)) throw new Error(`stack dependency cycle: ${[...trail, n].join(' -> ')}`);
    for (const d of m[n].dependencies || []) visit(byPath[d] || d.split('/').pop(), [...trail, n]);
    seen.add(n); order.push(n);
  };
  for (const n of Object.keys(m).sort()) visit(n);
  return order;
}

module.exports = { showcase, tierApp, corpus, stackOrder, BRIDGE, ROOT };
