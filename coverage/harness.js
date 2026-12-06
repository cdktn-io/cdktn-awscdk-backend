#!/usr/bin/env node
/**
 * Coverage harness: runs UNMODIFIED aws-cdk integ apps through the cdktn bridge and records raw outcomes.
 *
 *   node harness.js --list <file> --out <dir> [-j 8] [--timeout 120] [--force] [--keep-assets] [--context integ|legacy]
 *
 * <file> holds integ paths relative to <fork>/packages/@aws-cdk-testing/framework-integ/test (one per line, # comments).
 * Per app (own child processes, own output dir <out>/<id>/):
 *   cfn pass   synth with the stock CloudFormation backend (baseline: does the app synth at all here? which CFN types/features?)
 *   tf pass    synth with the bridge injected by shim/preload.ts
 *   validate   offline `terraform validate -json` on each emitted stack (awscc from the registry, cfncompat from PLUGIN_DIR;
 *              set TF_PLUGIN_CACHE_DIR, warmed by one init first, so parallel inits do not each download awscc)
 * --context integ (default): both passes get the context and env aws-cdk's integ runner synthesizes the app with for
 * its snapshots (feature flags, pragmas, lookup dummies, CDK_INTEG_* env; integ-context.js). --context legacy: none
 * of that (the harness before round 3: default flags, which `cdk init` projects do not have).
 * Writes <id>/result.json. Classification is a separate step (classify.js), so rules can be iterated without re-running.
 * No AWS calls: credentials are stripped from the child environment and providers are never configured (validate only).
 */
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const HOME_RE = new RegExp(require('os').homedir().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/', 'g');
const untilde = s => String(s).replace(HOME_RE, '~/'); // keep home paths out of recorded results

const HERE = __dirname;
const SPIKE = path.resolve(HERE, '..'); // repository root
const BRIDGE2 = process.env.COV_BRIDGE2 || path.join(SPIKE, 'bridge');
if (!process.env.COV_FORK) { console.error('set COV_FORK to the aws-cdk fork checkout (branch seam/synthesis-backend, built)'); process.exit(2); }
const FORK = path.resolve(process.env.COV_FORK);
const TESTROOT = path.join(FORK, 'packages/@aws-cdk-testing/framework-integ/test');
const PLUGINS = path.resolve(process.env.PLUGIN_DIR || path.join(SPIKE, 'plugins'));
/** CLI config for `terraform init`: awscc from the Terraform registry, only cdktn-io/cfncompat (dev builds) from PLUGINS */
const REGISTRY_TFRC = `provider_installation {
  filesystem_mirror {
    path    = ${JSON.stringify(PLUGINS)}
    include = ["registry.terraform.io/cdktn-io/cfncompat"]
  }
  direct {
    exclude = ["registry.terraform.io/cdktn-io/cfncompat"]
  }
}
plugin_cache_may_break_dependency_lock_file = true
`;
const PRELOAD = path.join(HERE, 'shim', 'preload.ts');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const flag = n => args.includes(n);
const CONTEXT_MODE = opt('--context', 'integ');
if (!['integ', 'legacy'].includes(CONTEXT_MODE)) { console.error('--context must be integ or legacy'); process.exit(2); }
const { integSynthOptions } = require('./integ-context');
const LIST = opt('--list'); const OUT = path.resolve(opt('--out', path.join(HERE, 'out')));
const JOBS = Number(opt('-j', '8')); const TIMEOUT = Number(opt('--timeout', '120')) * 1000;
if (!LIST) { console.error('usage: harness.js --list <file> --out <dir> [-j N] [--timeout S] [--force] [--keep-assets]'); process.exit(2); }

const tool = (spec, bin) => execFileSync('mise', ['x', spec, '--', 'which', bin], { encoding: 'utf8' }).trim();
const TSX_CJS = require.resolve('tsx/cjs', { paths: [BRIDGE2] });
const INTEG_PKG = path.join(FORK, 'packages/@aws-cdk-testing/framework-integ');
const NODE = tool('node@22', 'node');
const TERRAFORM = tool('terraform@1.17.0', 'terraform');

const baseEnv = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e)) { if (/^(AWS_|AWSVAULT|CDK_)/i.test(k)) delete e[k]; }
  return { ...e, AWS_EC2_METADATA_DISABLED: 'true', CHECKPOINT_DISABLE: '1', TF_IN_AUTOMATION: '1', TF_INPUT: '0', NO_COLOR: '1' };
};

/** run a command with a wall-clock limit; kills the whole process group on timeout */
function run(cmd, argv, { cwd, env, timeout, logFile }) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const log = fs.createWriteStream(logFile);
    const p = spawn(cmd, argv, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let timedOut = false; let bytes = 0;
    const sink = d => { bytes += d.length; if (bytes < 4e6) log.write(d); };
    p.stdout.on('data', sink); p.stderr.on('data', sink);
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-p.pid, 'SIGKILL'); } catch {} }, timeout);
    p.on('close', (code, signal) => { clearTimeout(timer); log.end(() => resolve({ code, signal, timedOut, ms: Date.now() - t0 })); });
    p.on('error', err => { clearTimeout(timer); log.end(() => resolve({ code: -1, signal: null, timedOut, ms: Date.now() - t0, spawnError: String(err) })); });
  });
}

/** first error out of a node stderr dump: message (joined continuation lines) and top frames */
function firstError(text) {
  const lines = text.split('\n');
  const re = /^([A-Za-z_.$]*(Error|Exception)(\s\[[A-Z_]+\])?|Error)\b.*/;
  let i = lines.findIndex(l => re.test(l) && !/^\s*at /.test(l));
  if (i < 0) i = lines.findIndex(l => /^«[A-Za-z]+»/.test(l)); // aws-cdk ValidationError: «Code» message
  if (i < 0) i = lines.findIndex(l => /^While synthesizing /.test(l)); // aws-cdk wraps a resolution error with the construct path
  if (i < 0) i = lines.findIndex(l => /\b(Error|error TS|Cannot find module)\b/.test(l));
  if (i < 0) return null;
  const msg = [lines[i]];
  let j = i + 1;
  while (j < lines.length && !/^\s+at /.test(lines[j]) && msg.length < 12 && lines[j].trim() !== '' ) { msg.push(lines[j]); j++; }
  const frames = [];
  for (; j < lines.length && frames.length < 8; j++) { if (/^\s+at /.test(lines[j])) frames.push(lines[j].trim().replace(HOME_RE, '~/')); }
  return { message: msg.join('\n').replace(HOME_RE, '~/').slice(0, 1500), frames };
}

function synthEnv(outdir, mode, reportFile, integ) {
  return {
    ...baseEnv(),
    ...(integ ? integ.env : {}),
    COV_BRIDGE2: BRIDGE2, COV_FORK: FORK, COV_MODE: mode, COV_REPORT: reportFile,
    CDK_OUTDIR: outdir, TSX_TSCONFIG_PATH: path.join(BRIDGE2, 'tsconfig.json'), // @cdktn/awscc/bridge path mapping
    // the CLI's context channel (integ runner: its context store); no Docker bundling either way
    CDK_CONTEXT_JSON: JSON.stringify({ ...(integ ? integ.context : {}), 'aws:cdk:bundling-stacks': [] }),
    CDKTN_BRIDGE_STRICT_CONTEXT: '1', // missing context lookups throw (with the keys) instead of deferring silently
  };
}

function rm(dir) { fs.rmSync(dir, { recursive: true, force: true }); }

function slimAssets(outdir) {
  // keep templates/manifests, drop staged asset trees (can be large)
  if (!fs.existsSync(outdir)) return;
  for (const f of fs.readdirSync(outdir)) {
    if (/^asset\./.test(f) || f === 'node_modules') rm(path.join(outdir, f));
  }
}

function countResources(file) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const c = k => Object.fromEntries(Object.entries(d[k] || {}).map(([t, v]) => [t, Object.keys(v).length]));
  return { resources: c('resource'), data: c('data'), outputs: Object.keys(d.output || {}).length };
}

async function validateStack(dir, file) {
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(file, path.join(dir, 'cdk.tf.json'));
  const env = baseEnv();
  const t0 = Date.now();
  fs.writeFileSync(path.join(dir, 'registry.tfrc'), REGISTRY_TFRC);
  const init = await run(TERRAFORM, ['init', '-backend=false', '-input=false', '-no-color'], { cwd: dir, env: { ...env, TF_CLI_CONFIG_FILE: path.join(dir, 'registry.tfrc') }, timeout: TIMEOUT, logFile: path.join(dir, 'init.log') });
  if (init.code !== 0) return { ok: false, initFailed: true, ms: Date.now() - t0, diagnostics: [{ summary: 'terraform init failed', detail: fs.readFileSync(path.join(dir, 'init.log'), 'utf8').slice(-800) }] };
  const v = await run(TERRAFORM, ['validate', '-json', '-no-color'], { cwd: dir, env, timeout: TIMEOUT, logFile: path.join(dir, 'validate.json') });
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(dir, 'validate.json'), 'utf8')); } catch {}
  if (!j) return { ok: false, timedOut: v.timedOut, ms: Date.now() - t0, diagnostics: [{ summary: 'terraform validate produced no JSON', detail: fs.readFileSync(path.join(dir, 'validate.json'), 'utf8').slice(0, 500) }] };
  const diags = (j.diagnostics || []).filter(d => d.severity === 'error');
  return {
    ok: j.valid === true, errorCount: j.error_count, warningCount: j.warning_count, ms: Date.now() - t0,
    diagnostics: diags.slice(0, 6).map(d => ({ summary: d.summary, detail: (d.detail || '').slice(0, 600), address: d.address, context: d.snippet && d.snippet.context })),
    summaries: Object.fromEntries(Object.entries(diags.reduce((m, d) => { m[d.summary] = (m[d.summary] || 0) + 1; return m; }, {}))),
  };
}

async function synthPass(file, dir, mode, integ) {
  const outdir = path.join(dir, mode === 'cfn' ? 'cfn.out' : 'cdk.out');
  const log = path.join(dir, `${mode}.log`); const report = path.join(dir, `${mode}.report.json`);
  rm(outdir); fs.mkdirSync(outdir, { recursive: true });
  const r = await run(NODE, ['--stack-trace-limit=40', '--preserve-symlinks', '-r', TSX_CJS, '-r', PRELOAD, file], {
    cwd: INTEG_PKG, // like integ-runner: NodejsFunction derives its project root from cwd
    env: synthEnv(outdir, mode, report, integ), timeout: TIMEOUT, logFile: log,
  });
  const text = fs.readFileSync(log, 'utf8');
  const res = { exit: r.code, signal: r.signal, timedOut: r.timedOut, ms: r.ms };
  if (r.code !== 0) { res.error = firstError(text) || { message: text.trim().split('\n').slice(-5).join('\n').slice(0, 800), frames: [] }; res.logTail = text.trim().split('\n').slice(-6).join('\n').slice(0, 1200); }
  if (fs.existsSync(report)) { try { res.report = JSON.parse(fs.readFileSync(report, 'utf8')); } catch {} }
  // multi-error mode (shim): every failing stack was recorded with its artifact id; the first one is the app's first error
  if (r.code !== 0 && res.report && res.report.errors && res.report.errors.length) {
    const e0 = res.report.errors[0];
    res.error = { message: e0.message.replace(HOME_RE, '~/').slice(0, 1500), frames: e0.frames.map(f => f.replace(HOME_RE, '~/')), stack: e0.stack && untilde(e0.stack), assertion: e0.assertion, viaShim: true };
  }
  if (!flag('--keep-assets')) slimAssets(outdir);
  return res;
}

async function runApp(rel) {
  const id = rel.replace(/\.ts$/, '').replace(/\//g, '__');
  const dir = path.join(OUT, id);
  const resFile = path.join(dir, 'result.json');
  if (fs.existsSync(resFile) && !flag('--force')) return JSON.parse(fs.readFileSync(resFile, 'utf8'));
  rm(dir); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(TESTROOT, rel);
  const result = { id, file: rel, module: rel.split('/')[0], context: CONTEXT_MODE };
  const t0 = Date.now();
  const integ = CONTEXT_MODE === 'integ' ? integSynthOptions(file, FORK) : undefined;
  if (integ) { result.integ = integ.meta; }
  result.cfn = await synthPass(file, dir, 'cfn', integ);
  result.tf = await synthPass(file, dir, 'tf', integ);
  const stacksDir = path.join(dir, 'cdk.out', 'terraform', 'stacks');
  result.stacks = {};
  if (fs.existsSync(stacksDir)) { // also after a failed run: the shim still emits the stacks that materialized
    for (const s of fs.readdirSync(stacksDir)) {
      const f = path.join(stacksDir, s, 'cdk.tf.json');
      if (!fs.existsSync(f)) continue;
      const entry = { ...countResources(f), assertion: !!(result.tf.report && result.tf.report.stacks && result.tf.report.stacks[s] && result.tf.report.stacks[s].assertion) };
      entry.validate = await validateStack(path.join(dir, 'validate', s), f);
      result.stacks[s] = entry;
    }
  }
  // CFN baseline inventory (types, sections, intrinsics) from the stock-backend templates
  const cfnOut = path.join(dir, 'cfn.out');
  if (result.cfn.exit === 0 && fs.existsSync(cfnOut)) {
    result.cfnInventory = {};
    let displayNames = {};
    try { for (const [k, a] of Object.entries(JSON.parse(fs.readFileSync(path.join(cfnOut, 'manifest.json'), 'utf8')).artifacts || {})) displayNames[k] = a.displayName || ''; } catch {}
    for (const f of fs.readdirSync(cfnOut).filter(x => x.endsWith('.template.json'))) {
      const t = JSON.parse(fs.readFileSync(path.join(cfnOut, f), 'utf8'));
      const types = {}; for (const r of Object.values(t.Resources || {})) types[r.Type] = (types[r.Type] || 0) + 1;
      const text = JSON.stringify(t);
      const intr = [...new Set((text.match(/"(Fn::[A-Za-z]+)"/g) || []).map(x => x.slice(1, -1)))];
      result.cfnInventory[f.replace('.template.json', '')] = {
        types, sections: Object.keys(t).filter(k => k !== 'Resources' && k !== 'Outputs'), intrinsics: intr,
        deletionPolicies: [...new Set(Object.values(t.Resources || {}).flatMap(r => [r.DeletionPolicy, r.UpdateReplacePolicy]).filter(Boolean))],
        conditions: Object.keys(t.Conditions || {}).length,
        resourceKeys: [...new Set(Object.values(t.Resources || {}).flatMap(r => Object.keys(r)).filter(k => !['Type', 'Properties', 'DependsOn', 'Metadata'].includes(k)))],
        parameterTypes: [...new Set(Object.values(t.Parameters || {}).map(p => p.Type))],
        exports: Object.values(t.Outputs || {}).filter(o => o.Export).length,
        // full static scan (kept per stack so the integ-tests DeployAssert stack can be separated)
        assertion: /DeployAssert/.test(f) || /(^|\/)DeployAssert$/.test(displayNames[f.replace('.template.json', '')] || ''),
        nested: !!types['AWS::CloudFormation::Stack'],
        customTypes: Object.keys(types).filter(x => /^Custom::|^AWS::CloudFormation::CustomResource$/.test(x)),
        resourceCount: Object.values(types).reduce((a, b) => a + b, 0),
        hasRules: !!t.Rules, ruleNames: Object.keys(t.Rules || {}), hasMappings: !!t.Mappings, hasTransform: !!t.Transform,
        conditionKeys: Object.values(t.Resources || {}).filter(r => r.Condition).length,
        importValues: (text.match(/"Fn::ImportValue"/g) || []).length,
        getStackOutput: (text.match(/"Fn::GetStackOutput"/g) || []).length,
      };
    }
    const dockers = fs.readdirSync(cfnOut).filter(x => x.endsWith('.assets.json')).reduce((n, f) => n + Object.keys(JSON.parse(fs.readFileSync(path.join(cfnOut, f), 'utf8')).dockerImages || {}).length, 0);
    result.cfnDockerImageAssets = dockers;
    try { result.usesCfnInclude = /CfnInclude|cloudformation-include/.test(fs.readFileSync(file, 'utf8')); } catch {}
    try { result.cfnMissingContext = (JSON.parse(fs.readFileSync(path.join(cfnOut, 'manifest.json'), 'utf8')).missing || []).map(m => m.key); } catch {}
  }
  result.totalMs = Date.now() - t0;
  fs.writeFileSync(resFile, untilde(JSON.stringify(result, null, 1))); // no home paths in recorded results
  return result;
}

(async () => {
  const apps = fs.readFileSync(LIST, 'utf8').split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  fs.mkdirSync(OUT, { recursive: true });
  let next = 0; let done = 0; const t0 = Date.now();
  const worker = async () => {
    while (next < apps.length) {
      const rel = apps[next++];
      try { await runApp(rel); } catch (e) { console.error('harness error', rel, e); }
      done++; if (done % 10 === 0 || done === apps.length) console.log(`[${done}/${apps.length}] ${Math.round((Date.now() - t0) / 1000)}s`);
    }
  };
  await Promise.all(Array.from({ length: JOBS }, worker));
  console.log(`done ${apps.length} apps in ${Math.round((Date.now() - t0) / 1000)}s with -j ${JOBS}`);
})();
