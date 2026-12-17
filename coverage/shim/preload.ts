/**
 * Coverage-harness preload: makes an UNMODIFIED aws-cdk integ app synthesize through the cdktn bridge.
 * Loaded with `node -r tsx/cjs -r preload.ts app.ts` (cwd = the integ package). The bridge is the built package in
 * bridge/lib (`pnpm build` first).
 *
 * 1. Module resolution: the fork's integ apps would resolve aws-cdk-lib/constructs/cdktn through the fork's
 *    own node_modules (a second module copy). Redirect those to bridge's copy so the bridge and the app share one
 *    instance.
 * 2. Backend injection: the seam only accepts the backend as `new App({synthesisBackendBeta1})` (the context key
 *    is private and randomised per process; there is no env var). So replace the `App` export of core/lib/app.js
 *    with a subclass that adds the prop. `import { App } from 'aws-cdk-lib'` is a live re-export getter chain.
 */
const Module = require('module');
const path = require('path');
const B2 = process.env.COV_BRIDGE2 as string;
const FORK = process.env.COV_FORK as string;
const origResolve = Module._resolveFilename;
const fakeParent = (dir: string) => ({ id: 'cov', filename: path.join(dir, 'x.js'), paths: Module._nodeModulePaths(dir) });
Module._resolveFilename = function (request: string, parent: any, isMain: boolean, opts: any) {
  if (/^(aws-cdk-lib|constructs|cdktn)(\/|$)/.test(request)) { return origResolve.call(this, request, fakeParent(B2), isMain, opts); }
  if (/^@aws-cdk\/(integ-tests-alpha|region-info)(\/|$)/.test(request)) { return origResolve.call(this, request, fakeParent(FORK), isMain, opts); }
  return origResolve.call(this, request, parent, isMain, opts);
};

// The re-export chain (aws-cdk-lib -> core -> core/lib -> core/lib/app) is lazy and caches on first read, and the
// circular-import order only works when core/lib/app.js is the entry. So hook the load of './app' from core/lib/index.js
// and swap its `App` export right after it loads, before any getter caches it.
const origLoad = Module._load;
const injected: { n: number } = { n: 0 };
let backend: any;
Module._load = function (request: string, parent: any, isMain: boolean) {
  const r = origLoad.call(this, request, parent, isMain);
  if (process.env.COV_MODE !== 'cfn' && request === './app' && parent?.filename?.endsWith(path.join('core', 'lib', 'index.js')) && r?.App && !r.__covPatched) {
    const Orig = r.App;
    class BridgedApp extends Orig {
      constructor(props: any = {}) {
        injected.n++;
        const { CdktnSynthesisBackend } = require(path.join(B2, 'lib'));
        installMultiError();
        // BRIDGE_RETAIN_POLICY: the emulator tier synthesizes with 'record' so destroy deletes what it created
        backend ??= new CdktnSynthesisBackend({ region: 'us-east-1', retainPolicy: process.env.BRIDGE_RETAIN_POLICY || undefined });
        super({
          ...props,
          synthesisBackendBeta1: props.synthesisBackendBeta1 ?? backend,
          // COV_CONTEXT: extra context as JSON (run-updatepolicy.sh --drop: the opt-in policy drop)
          context: { targetVersions: { terraform: '>=1.16.3', opentofu: '>=1.12.4' }, ...(process.env.COV_CONTEXT ? JSON.parse(process.env.COV_CONTEXT) : {}), ...(props.context ?? {}) },
        });
      }
    }
    Object.defineProperty(BridgedApp, 'name', { value: 'App' });
    r.App = BridgedApp;
    r.__covPatched = true;
  }
  return r;
};
(globalThis as any).__COV_INJECTED = injected;

// ---- multi-error mode (COV_MULTI != 0): keep synthesizing the other stacks after one stack fails ----
// Wraps (does not edit) StackBridge.materialize: a failing stack is recorded with its artifact id and an
// `assertion` flag (the integ-tests DeployAssert stack), then the next stack runs. Failed stacks are left out of
// HostedSynthesis so the stacks that did materialize are still emitted (and validated by the harness).
const stackErrors: any[] = [];
const isAssertionStack = (s: any) => /(^|\/)DeployAssert$/.test(s.node.path) || /DeployAssert/.test(s.artifactId);
const failedTf = new Set<any>();
let installed = false;
function installMultiError() {
  if (installed || process.env.COV_MULTI === '0') { return; }
  installed = true;
  const { StackBridge } = require(path.join(B2, 'lib', 'materialize'));
  const { HostedSynthesis } = require(require.resolve('cdktn', { paths: [B2] }));
  const origMat = StackBridge.prototype.materialize;
  StackBridge.prototype.materialize = function () {
    try { return origMat.call(this); } catch (e: any) {
      const st = this.cdkStack;
      const frames = String(e?.stack ?? '').split('\n').filter((l: string) => /^\s+at /.test(l)).slice(0, 12).map((l: string) => l.trim());
      stackErrors.push({ stack: st.artifactId, path: st.node.path, assertion: isAssertionStack(st), message: String(e?.message ?? e), frames, stage: 'materialize' });
      failedTf.add(this.tfStack);
    }
  };
  const origSynth = HostedSynthesis.synth;
  HostedSynthesis.synth = function (stacks: any[], opts: any) {
    const ok = stacks.filter(s => !failedTf.has(s));
    if (!ok.length) { return; }
    try { return origSynth.call(this, ok, opts); } catch (e: any) {
      const frames = String(e?.stack ?? '').split('\n').filter((l: string) => /^\s+at /.test(l)).slice(0, 12).map((l: string) => l.trim());
      stackErrors.push({ stack: null, assertion: false, message: String(e?.message ?? e), frames, stage: 'hosted-synth' });
    }
  };
}
// At exit, dump what the bridge recorded (losses/warnings/mapped resources per stack) for the harness.
process.on('exit', () => {
  const out = process.env.COV_REPORT;
  if (!out) { return; }
  try {
    const { bridges } = require(path.join(B2, 'lib', 'materialize'));
    const stacks: any = {};
    for (const [stack, b] of bridges as Map<any, any>) {
      stacks[stack.artifactId] = { assertion: isAssertionStack(stack), failed: (b.hasTfStack ?? true) && failedTf.has(b.tfStack), cfnResources: Object.keys(b.report.mapping).length, losses: b.report.losses, warnings: b.report.warnings, assets: b.report.assets?.length ?? 0, ...(b.report.userDataBytes ? { userDataBytes: b.report.userDataBytes, userDataUnknown: b.report.userDataUnknown ?? {} } : {}) };
    }
    if (stackErrors.length && !process.exitCode) { process.exitCode = 1; }
    require('fs').writeFileSync(out, JSON.stringify({ appsConstructed: injected.n, stacks, errors: stackErrors }));
  } catch (e) { /* bridge never loaded (app failed before new App) */ }
});
