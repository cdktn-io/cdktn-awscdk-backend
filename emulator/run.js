#!/usr/bin/env node
/**
 * T1 emulator apply runner. For each test and tool, on a fresh emulator:
 *   fixtures → synth through the bridge → endpoint override per stack → cdk-assets publish (if the app has assets)
 *   → init → apply → honesty guard → visibility check → re-plan must be empty → test checks
 *   → optional in-place update (apply, guard, re-plan empty, checks) → destroy (reverse order) → afterDestroy
 *   → leftover check. Synth uses retainPolicy 'record' (destroy deletes everything) unless the test sets retainPolicy.
 *
 *   node emulator/run.js [--tool terraform|tofu|both] [--jobs N] [--port-base 9450] <test>...
 *   tests: names from emulator/tests/index.js (`all`, `showcase`, `corpus`, or a name / corpus id)
 *
 * Results: emulator/.scratch/runs/<test>/<tool>/ (logs, state JSON, result.json) and a summary on stdout.
 * Never real AWS: every AWS call goes to https://127.0.0.1:<port> with the emulator's dummy credentials.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { run, aws, awsJson, toolBin, firstError } = require('./lib/sh');
const { checkState } = require('./lib/guard');
const inventory = require('./lib/inventory');
const { writeOverride } = require('./lib/override');
const { stackOrder } = require('./lib/synth');

const HERE = __dirname;
// the image emu.sh starts follows T1_EMULATOR (stock pin by default; lib/image.js)
process.env.EMULATOR_IMAGE = require('./lib/image').selected().image;
const SCRATCH = process.env.T1_SCRATCH || path.join(HERE, '.scratch');
const PLUGIN_DIR = process.env.T1_PLUGIN_DIR = process.env.T1_PLUGIN_DIR || path.join(SCRATCH, 'plugins');
const FIXTURE_BUCKETS = ['tfstate', 'cdk-hnb659fds-assets-000000000000-us-east-1', 't1-cfncompat-responses'];

function emulatorEnv(port) {
  const out = execFileSync(path.join(HERE, 'emu.sh'), ['env', String(port)], { encoding: 'utf8', env: { ...process.env, T1_SCRATCH: SCRATCH } });
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(AWS_|AWSVAULT|TF_PLUGIN_CACHE_DIR)/.test(k)) delete env[k];
  for (const line of out.split('\n')) {
    const m = line.match(/^export (.*)$/);
    if (m) for (const kv of m[1].split(' ')) { const i = kv.indexOf('='); env[kv.slice(0, i)] = kv.slice(i + 1); }
  }
  return env;
}

function setupScratch() {
  fs.mkdirSync(SCRATCH, { recursive: true });
  // terraform: awscc from the Terraform registry, cfncompat from PLUGIN_DIR; tofu passes -plugin-dir, which overrides this
  const cfncompat = 'registry.terraform.io/cdktn-io/cfncompat';
  fs.writeFileSync(path.join(SCRATCH, 'cli.tfrc'), `disable_checkpoint = true
provider_installation {
  filesystem_mirror {
    path    = ${JSON.stringify(PLUGIN_DIR)}
    include = ["${cfncompat}"]
  }
  direct {
    exclude = ["${cfncompat}"]
  }
}
`);
  if (!fs.existsSync(PLUGIN_DIR)) throw new Error(`no plugin dir at ${PLUGIN_DIR}: run emulator/setup.sh first`);
}

class Ctx {
  constructor(test, tool, port) {
    Object.assign(this, { test, tool, port });
    this.dir = path.join(SCRATCH, 'runs', test.name.replace(/[^A-Za-z0-9_.-]/g, '_'), tool);
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    this.log = path.join(this.dir, 'run.log');
    this.steps = [];
    this.fakes = [...(test.fakes || [])];
    this.endpoint = `https://127.0.0.1:${port}`;
  }
  note(step, ok, detail = '') {
    this.steps.push({ step, ok, detail });
    fs.appendFileSync(this.log, `## ${step}: ${ok ? 'ok' : 'FAIL'} ${detail}\n`);
    if (!ok) throw Object.assign(new Error(`${step}: ${detail}`), { step, handled: true });
  }
  aws(args) { return aws(this.env, args, { logFile: this.log }); }
  awsJson(args) { return awsJson(this.env, args, { logFile: this.log }); }
  stackDir(s) { return path.join(this.work, s); }
  tf(stack, args, logName) {
    const lf = path.join(this.dir, `${stack}.${logName || args[0]}.log`);
    const r = run(toolBin(this.tool), [...args, '-no-color'], { cwd: this.stackDir(stack), env: this.env, logFile: lf });
    return { ...r, logFile: lf };
  }
  state(stack) {
    const r = this.tf(stack, ['show', '-json'], 'show');
    const doc = JSON.parse(r.stdout);
    fs.writeFileSync(path.join(this.dir, `${stack}.state.json`), JSON.stringify(doc, null, 1));
    return doc;
  }
  outputs(stack) {
    const r = this.tf(stack, ['output', '-json'], 'output');
    return Object.fromEntries(Object.entries(JSON.parse(r.stdout || '{}')).map(([k, v]) => [k, v.value]));
  }
  /** edit a stack's cdk.tf.json in the work copy (a test's update step); never the synth output */
  editStack(stack, fn) {
    const f = path.join(this.stackDir(stack), 'cdk.tf.json');
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    fn(j);
    fs.writeFileSync(f, JSON.stringify(j, null, 1));
  }
  /** copy a synthesized assembly into the work dir (fresh or replacing stack configs) and write the overrides */
  install(asmDir, { keepState = false } = {}) {
    this.asm = asmDir;
    this.work = path.join(this.dir, 'work');
    const src = path.join(asmDir, 'terraform', 'stacks');
    this.stacks = stackOrder(asmDir);
    for (const s of this.stacks) {
      const d = this.stackDir(s);
      if (!keepState) fs.rmSync(d, { recursive: true, force: true });
      fs.mkdirSync(d, { recursive: true });
      fs.cpSync(path.join(src, s), d, { recursive: true });
      writeOverride(d, this.endpoint);
    }
  }
}

function applyAndCheck(ctx, label) {
  for (const s of ctx.stacks) {
    const a = ctx.tf(s, ['apply', '-auto-approve', '-input=false'], `${label}-apply`);
    ctx.note(`${label} apply ${s}`, a.code === 0, a.code === 0 ? (a.out.match(/Apply complete![^\n]*/) || [''])[0] : firstError(a.out) || `exit ${a.code}`);
    const g = checkState(ctx.state(s), ctx.fakes);
    fs.writeFileSync(path.join(ctx.dir, `${s}.${label}-guard.json`), JSON.stringify(g, null, 1));
    ctx.guard = ctx.guard || {};
    ctx.guard[s] = g;
    ctx.note(`${label} guard ${s}`, g.ok,
      g.ok ? `${g.real.length} real, ${g.faked.length} declared fake, ${g.local.length} non-Cloud-Control` : g.violations.map(v => `${v.address} (${v.type})`).join(', '));
  }
  visibility(ctx, label);
  for (const s of ctx.stacks) {
    const p = ctx.tf(s, ['plan', '-detailed-exitcode', '-input=false'], `${label}-replan`);
    ctx.note(`${label} re-plan ${s} empty`, p.code === 0,
      p.code === 0 ? '' : p.code === 2 ? (p.out.match(/Plan:[^\n]*/) || ['diff'])[0] + ' ' + (p.out.match(/# \S+ (will be|must be)[^\n]*/g) || []).slice(0, 4).join('; ') : firstError(p.out) || `exit ${p.code}`);
  }
}

/** every real (non-fake) resource in state must appear in its owning service's own listing */
function visibility(ctx, label) {
  const { REAL } = require('./lib/guard');
  const now = inventory.snapshot(ctx.env, ctx.regions);
  const add = inventory.added(ctx.baseline, now);
  const want = {};
  for (const g of Object.values(ctx.guard)) for (const r of g.real) want[r.cfnType] = (want[r.cfnType] || 0) + 1;
  const missing = [];
  for (const [cfn, n] of Object.entries(want)) {
    if (!REAL.types[cfn].inventory) continue;
    const have = (add[cfn] || []).filter(x => !x.startsWith('<inventory failed')).length;
    if (have < n) missing.push(`${cfn}: ${n} in state, ${have} new in the service`);
  }
  ctx.note(`${label} visible through service APIs`, missing.length === 0, missing.join('; ') || Object.entries(want).map(([k, n]) => `${k.split('::').slice(1).join('::')}×${n}`).join(' '));
}

function destroyAll(ctx) {
  let ok = true; const errs = [];
  for (const s of [...(ctx.stacks || [])].reverse()) {
    if (!fs.existsSync(path.join(ctx.stackDir(s), '.terraform'))) continue;
    // as the engine does: without the flag, OpenTofu exits 1 after a destroy that forgets objects
    const forget = ctx.tool === 'tofu' ? ['-suppress-forget-errors'] : [];
    const d = ctx.tf(s, ['destroy', '-auto-approve', '-input=false', ...forget], 'destroy');
    if (d.code !== 0) { ok = false; errs.push(`${s}: ${firstError(d.out) || `exit ${d.code}`}`); }
  }
  return { ok, detail: errs.join('; ') };
}

function fixtures(ctx) {
  for (const b of FIXTURE_BUCKETS) {
    const r = ctx.aws(['s3api', 'create-bucket', '--bucket', b]);
    if (r.code !== 0) ctx.note('fixtures', false, r.out.trim());
  }
  ctx.aws(['s3api', 'put-bucket-versioning', '--bucket', 'tfstate', '--versioning-configuration', 'Status=Enabled']);
}

function publishAssets(ctx) {
  const manifests = fs.readdirSync(ctx.asm).filter(f => f.endsWith('.assets.json'));
  for (const m of manifests) {
    const j = JSON.parse(fs.readFileSync(path.join(ctx.asm, m), 'utf8'));
    if (Object.keys(j.dockerImages || {}).length) ctx.note(`assets ${m}`, false, 'Docker image assets are not run in T1 (the colima VM cannot reach a host registry)');
    if (!Object.keys(j.files || {}).length) continue;
    const r = run(path.join(HERE, 'node_modules', '.bin', 'cdk-assets'), ['-p', path.join(ctx.asm, m), 'publish'], { env: ctx.env, logFile: path.join(ctx.dir, 'assets.log') });
    ctx.note(`cdk-assets publish ${m}`, r.code === 0, r.code === 0 ? `${Object.keys(j.files).length} file asset(s)` : r.out.trim().split('\n').slice(-1)[0]);
  }
}

async function runOne(test, tool, port) {
  const ctx = new Ctx(test, tool, port);
  const t0 = Date.now();
  // the bridge default 'forget' leaves retained resources behind on destroy; every synth entry point reads this
  process.env.BRIDGE_RETAIN_POLICY = test.retainPolicy || 'record';
  let result = 'pass'; let failed = null;
  const start = run(path.join(HERE, 'emu.sh'), ['start', String(port)], { env: { ...process.env, T1_SCRATCH: SCRATCH }, logFile: ctx.log });
  try {
    ctx.note('emulator start (telemetry off)', start.code === 0, start.out.trim().split('\n').slice(-1)[0]);
    ctx.env = emulatorEnv(port);
    fixtures(ctx);
    if (test.beforeSynth) await test.beforeSynth(ctx);
    let asm;
    try { asm = await test.synth(ctx); } catch (e) { ctx.note('synth', false, e.message); }
    ctx.install(asm);
    ctx.note('synth', true, `${ctx.stacks.length} stack(s): ${ctx.stacks.join(', ')}`);
    publishAssets(ctx);
    if (test.prepare) await test.prepare(ctx);
    ctx.regions = [...new Set(ctx.stacks.flatMap(s => inventory.providerRegions(JSON.parse(fs.readFileSync(path.join(ctx.stackDir(s), 'cdk.tf.json'), 'utf8')))))];
    ctx.baseline = inventory.snapshot(ctx.env, ctx.regions);
    for (const s of ctx.stacks) {
      const i = ctx.tf(s, ['init', ...(ctx.tool === 'tofu' ? [`-plugin-dir=${PLUGIN_DIR}`] : []), '-input=false'], 'init');
      ctx.note(`init ${s}`, i.code === 0, i.code === 0 ? '' : firstError(i.out) || `exit ${i.code}`);
    }
    applyAndCheck(ctx, 'initial');
    if (test.check) { try { ctx.note('checks', true, (await test.check(ctx)) || ''); } catch (e) { if (e.handled) throw e; ctx.note('checks', false, e.message); } }
    if (test.update) {
      try { await test.update(ctx); } catch (e) { if (e.handled) throw e; ctx.note('update edit', false, e.message); }
      applyAndCheck(ctx, 'update');
      if (test.checkUpdate) { try { ctx.note('update checks', true, (await test.checkUpdate(ctx)) || ''); } catch (e) { if (e.handled) throw e; ctx.note('update checks', false, e.message); } }
    }
  } catch (e) {
    result = 'fail';
    failed = e.handled ? e.message : `${e.step || 'runner'}: ${e.message}`;
    if (!e.handled) fs.appendFileSync(ctx.log, String(e.stack) + '\n');
  }
  // teardown runs whatever happened above, on the same fresh emulator
  if (ctx.env && ctx.stacks) {
    const d = destroyAll(ctx);
    ctx.steps.push({ step: 'destroy', ok: d.ok, detail: d.detail });
    if (!d.ok && result === 'pass') { result = 'fail'; failed = `destroy: ${d.detail}`; }
    if (d.ok && test.afterDestroy) {
      let detail = ''; let ok = true;
      try { detail = (await test.afterDestroy(ctx)) || ''; } catch (e) { ok = false; detail = e.message; }
      ctx.steps.push({ step: 'after destroy', ok, detail });
      fs.appendFileSync(ctx.log, `## after destroy: ${ok ? 'ok' : 'FAIL'} ${detail}\n`);
      if (!ok && result === 'pass') { result = 'fail'; failed = `after destroy: ${detail}`; }
    }
    if (ctx.baseline) {
      const left = inventory.added(ctx.baseline, inventory.snapshot(ctx.env, ctx.regions));
      const allow = test.allowLeftovers || [];
      const all = Object.entries(left).flatMap(([k, v]) => v.map(x => ({ k, x })));
      const real = all.filter(({ x }) => !allow.some(re => re.test(x))).map(({ k, x }) => `${k}: ${x}`);
      const allowed = all.filter(({ x }) => allow.some(re => re.test(x))).map(({ x }) => x);
      ctx.steps.push({ step: 'nothing left (service APIs)', ok: real.length === 0, detail: real.join(', ') + (allowed.length ? `allowed by the test: ${allowed.join(', ')}` : '') });
      if (real.length && result === 'pass') { result = 'fail'; failed = `leftovers after destroy: ${real.join(', ')}`; }
    }
  }
  if (ctx.env) fs.writeFileSync(path.join(ctx.dir, 'emulator.log'), run('docker', ['logs', `bridge-t1-${port}`]).out);
  run(path.join(HERE, 'emu.sh'), ['stop', String(port)], { env: { ...process.env, T1_SCRATCH: SCRATCH } });
  // a test that is expected to fail (the guard's own negative test) passes only when it fails at that step
  let verdict = result;
  if (test.expectFailAt) {
    verdict = result === 'fail' && failed && failed.startsWith(test.expectFailAt) ? 'pass' : 'fail';
    if (verdict === 'fail') failed = `expected a failure at "${test.expectFailAt}", got: ${failed || 'a green run'}`;
  }
  const res = { test: test.name, tool, result: verdict, raw: result, firstError: verdict === 'pass' && !test.expectFailAt ? null : failed, seconds: Math.round((Date.now() - t0) / 1000), steps: ctx.steps };
  fs.writeFileSync(path.join(ctx.dir, 'result.json'), JSON.stringify(res, null, 1));
  return res;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(n); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
  const toolArg = opt('--tool', 'both'); const jobs = Number(opt('--jobs', '1')); const portBase = Number(opt('--port-base', '9450'));
  const tools = toolArg === 'both' ? ['terraform', 'tofu'] : [toolArg];
  const one = opt('--one');
  setupScratch();
  const { resolve } = require('./tests');
  if (one) { // child mode: one test, one tool, one port (the runner is synchronous inside a test)
    const r = await runOne(resolve([one])[0], tools[0], portBase);
    process.exit(r.result === 'pass' ? 0 : 1);
  }
  const tests = resolve(args.length ? args : ['all']);
  const queue = tests.flatMap(t => tools.map(tool => ({ t, tool })));
  const results = []; let next = 0;
  const { spawn } = require('child_process');
  const worker = async slot => {
    while (next < queue.length) {
      const { t, tool } = queue[next++];
      const port = portBase + slot;
      await new Promise(res => spawn(process.execPath, [__filename, '--one', t.name, '--tool', tool, '--port-base', String(port)], { stdio: 'inherit' }).on('close', res));
      const f = path.join(SCRATCH, 'runs', t.name.replace(/[^A-Za-z0-9_.-]/g, '_'), tool, 'result.json');
      const r = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { test: t.name, tool, result: 'fail', firstError: 'runner crashed (no result.json)', seconds: 0 };
      results.push(r);
      console.log(`${r.result.toUpperCase().padEnd(4)} ${r.test} [${tool}] ${r.seconds}s${r.firstError ? ' — ' + r.firstError : ''}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, (_, i) => worker(i)));
  const file = path.join(SCRATCH, `summary-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(results, null, 1));
  console.log(`${results.filter(r => r.result === 'pass').length}/${results.length} passed; ${file}`);
  const gaps = require('./lib/known-gaps');
  const v = gaps.verdict(results, gaps.load(require('./lib/image').selected().flavour));
  for (const r of v.labelled.filter(r => r.gapLabel === 'new-failure' || r.gapLabel === 'stale-gap')) {
    console.log(`${r.gapLabel === 'stale-gap' ? 'STALE GAP (now passes; remove it from known-gaps.json)' : 'NEW FAILURE'} ${r.test} [${r.tool}]`);
  }
  console.log(`known gaps: ${v.counts.knownGap}, new failures: ${v.counts.newFailure}, stale gaps: ${v.counts.staleGap}`);
  process.exit(v.ok ? 0 : 1);
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(2); });
module.exports = { runOne };
