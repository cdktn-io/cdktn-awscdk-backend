// @ts-check
'use strict';
const fs = require('fs');
const path = require('path');
const { run } = require('./process');
const { binaryName, probe, checkVersion, forgetArgs } = require('./binary');
const { prepareWorkspace, recordBackend, hasLocalResources, entryBackend, localStateFile } = require('./workspace');
const { interpretPlan, outputsFromJson } = require('./plan');

const DEPLOY_PLAN = 'cdk-deploy.tfplan';
const DESTROY_PLAN = 'cdk-destroy.tfplan';

/**
 * @typedef {import('./contract').EngineStack} EngineStack
 * @typedef {import('./contract').EngineContext} EngineContext
 * @typedef {import('./contract').EngineResult} EngineResult
 * @typedef {import('./contract').IDeploymentEngine} IDeploymentEngine
 * @typedef {import('./binary').Tool} Tool
 * @typedef {import('./workspace').Workspace} Workspace
 * @typedef {import('./contract').EnginePreparedChange & { planFile: string, tool: Tool, ws: Workspace }} PreparedPlan
 */

/**
 * Deploys `cdk:deployable` artifacts with engine id `terraform` by running terraform or tofu in a workspace outside
 * the cloud assembly: init, a saved plan shown for approval, then apply of exactly that plan.
 * @implements {IDeploymentEngine}
 */
class TerraformEngine {
  constructor() {
    this.engineIds = ['terraform'];
    /** @type {Map<string, Promise<Tool>>} */
    this.tools = new Map();
  }

  capabilities() {
    return { rollback: false, parameters: false, tags: false };
  }

  /** @param {EngineStack} stack @param {unknown} _options @param {EngineContext} ctx @returns {Promise<PreparedPlan>} */
  async prepare(stack, _options, ctx) {
    const { tool, ws, env } = await this.init(stack, ctx);
    const planFile = path.join(ws.dir, DEPLOY_PLAN);
    fs.rmSync(planFile, { force: true });
    await this.plan(tool, ws, env, ctx, [`-out=${DEPLOY_PLAN}`]);
    const change = interpretPlan(await this.show(tool, ws, env, DEPLOY_PLAN));
    const header = `${tool.flavor} ${tool.version} plan for ${stack.displayName} (workspace ${ws.dir}):`;
    return {
      noOp: change.noOp,
      destructiveChanges: change.destructiveChanges,
      permissionChange: change.permissionChange,
      pendingChangeRef: planFile,
      render: () => `${header}\n${change.text}`,
      planFile,
      tool,
      ws,
    };
  }

  /** @param {EngineStack} stack @param {any} prepared @param {EngineContext} ctx @returns {Promise<EngineResult>} */
  async execute(stack, prepared, ctx) {
    const p = /** @type {PreparedPlan} */ (prepared);
    try {
      const result = await this.apply(p.tool, p.ws, this.env(ctx), ctx, p.planFile);
      if (!result) { await reportForgotten(ctx, p.destructiveChanges); }
      return result ?? { type: 'success', outputs: await this.outputs(stack, ctx) };
    } finally {
      fs.rmSync(p.planFile, { force: true });
    }
  }

  /** @param {EngineStack} _stack @param {any} prepared */
  async discard(_stack, prepared) {
    fs.rmSync(/** @type {PreparedPlan} */ (prepared).planFile, { force: true });
  }

  /** @param {EngineStack} stack @param {EngineContext} ctx @returns {Promise<EngineResult>} */
  async destroy(stack, ctx) {
    // no workspace and no local state: never deployed from here. A remote backend's state may come from elsewhere
    // (a pipeline's build container), so it is always planned.
    const backend = entryBackend(stack);
    const stateFile = localStateFile(ctx.workspaceDirectory, backend);
    if (stateFile && !fs.existsSync(ctx.workspaceDirectory) && !fs.existsSync(stateFile)) { return { type: 'success', existed: false }; }
    const { tool, ws, env } = await this.init(stack, ctx);
    if (ws.stateFile && !hasLocalResources(ws)) { return { type: 'success', existed: false }; }
    const planFile = path.join(ws.dir, DESTROY_PLAN);
    try {
      await this.plan(tool, ws, env, ctx, ['-destroy', `-out=${DESTROY_PLAN}`]);
      const change = interpretPlan(await this.show(tool, ws, env, DESTROY_PLAN));
      if (change.noOp) { return { type: 'success', existed: false }; }
      await ctx.progress({ message: change.text.split('\n').pop() ?? '', status: 'info' });
      const result = await this.apply(tool, ws, env, ctx, DESTROY_PLAN);
      if (!result) { await reportForgotten(ctx, change.destructiveChanges); }
      return result ?? { type: 'success' };
    } finally {
      fs.rmSync(planFile, { force: true });
    }
  }

  /** @param {EngineStack} stack @param {EngineContext} ctx */
  async outputs(stack, ctx) {
    if (!fs.existsSync(path.join(ctx.workspaceDirectory, '.terraform'))) { return {}; }
    const tool = await this.tool(stack, ctx);
    const r = await run(tool.bin, ['output', '-json'], { cwd: ctx.workspaceDirectory, env: this.env(ctx) });
    if (r.code !== 0) { throw new Error(`${tool.bin} output failed: ${tail(r.stderr || r.stdout)}`); }
    return outputsFromJson(JSON.parse(r.stdout || '{}'));
  }

  /** @param {EngineStack} stack @param {EngineContext} ctx */
  async init(stack, ctx) {
    const tool = await this.tool(stack, ctx);
    const ws = prepareWorkspace(stack, ctx);
    const env = this.env(ctx);
    await ctx.progress({ message: `${tool.flavor} ${tool.version}: init in ${ws.dir}`, status: 'info' });
    const r = await run(tool.bin, ['init', '-input=false', '-no-color'], { cwd: ws.dir, env, signal: ctx.abortSignal, onInterrupt: interruptNotice(ctx, tool) });
    if (r.code !== 0) { throw new Error(`${tool.bin} init failed in ${ws.dir}: ${tail(r.stderr || r.stdout)}`); }
    recordBackend(ws);
    return { tool, ws, env };
  }

  /** Runs `plan -json`; throws on errors (a lock conflict says how to recover) */
  async plan(tool, ws, env, ctx, extra) {
    const diags = [];
    const r = await run(tool.bin, ['plan', '-input=false', '-json', ...lockArgs(ctx), ...extra], {
      cwd: ws.dir, env, signal: ctx.abortSignal, onInterrupt: interruptNotice(ctx, tool),
      onJson: (m) => { if (m.type === 'diagnostic') { diags.push(m.diagnostic); } },
    });
    if (r.code !== 0) {
      const err = new Error(failureText(`${tool.bin} plan`, ws, diags, r));
      if (isLock(diags)) { err.name = 'EngineStateLocked'; }
      throw err;
    }
  }

  async show(tool, ws, env, planFile) {
    const r = await run(tool.bin, ['show', '-json', planFile], { cwd: ws.dir, env });
    if (r.code !== 0) { throw new Error(`${tool.bin} show failed: ${tail(r.stderr || r.stdout)}`); }
    return JSON.parse(r.stdout);
  }

  /**
   * Applies a saved plan, forwarding resource events as progress
   * @returns {Promise<EngineResult | undefined>} undefined on success
   */
  async apply(tool, ws, env, ctx, planFile) {
    const diags = [];
    const reported = new Set();
    let started = false;
    const r = await run(tool.bin, ['apply', '-input=false', '-json', ...lockArgs(ctx), ...forgetArgs(tool), planFile], {
      cwd: ws.dir, env, signal: ctx.abortSignal, onInterrupt: interruptNotice(ctx, tool),
      onJson: async (m) => {
        const status = { apply_start: 'start', apply_progress: 'progress', apply_complete: 'complete', apply_errored: 'errored' }[m.type];
        if (status) {
          started = true;
          await ctx.progress({ message: m['@message'], status, resource: m.hook?.resource?.addr });
        } else if (m.type === 'diagnostic') {
          diags.push(m.diagnostic);
          // an interrupt halts every pending resource with the same error: report each error text once
          if (m.diagnostic?.severity === 'error' && !reported.has(m.diagnostic.summary)) {
            reported.add(m.diagnostic.summary);
            await ctx.progress({ message: `error: ${m.diagnostic.summary}`, status: 'errored', resource: m.diagnostic.address });
          }
        }
      },
    });
    if (r.code === 0) { return undefined; }
    const message = failureText(`${tool.bin} apply`, ws, diags, r);
    if (isLock(diags)) { return { type: 'locked', message }; }
    return { type: started ? 'partial-apply' : 'failed', message };
  }

  /** @param {EngineStack} stack @param {EngineContext} ctx */
  tool(stack, ctx) {
    const bin = binaryName(ctx.engineConfig, process.env);
    let t = this.tools.get(bin);
    if (!t) {
      t = probe(bin, this.env(ctx));
      this.tools.set(bin, t);
    }
    return t.then((tool) => { checkVersion(tool, stack.engineProperties.requiredVersions); return tool; });
  }

  /**
   * The child's environment: the CLI's own (credentials, AWS_* settings) plus the engine config's
   * `cliConfigFile` (TF_CLI_CONFIG_FILE), `pluginCacheDir` (TF_PLUGIN_CACHE_DIR) and `env`
   * @param {EngineContext} ctx @returns {NodeJS.ProcessEnv}
   */
  env(ctx) {
    const c = /** @type {any} */ (ctx.engineConfig);
    const abs = (p) => path.resolve(ctx.projectDirectory, p);
    return {
      ...process.env,
      TF_IN_AUTOMATION: '1',
      TF_INPUT: '0',
      CHECKPOINT_DISABLE: '1',
      ...(c.cliConfigFile ? { TF_CLI_CONFIG_FILE: abs(c.cliConfigFile) } : {}),
      ...(c.pluginCacheDir ? { TF_PLUGIN_CACHE_DIR: abs(c.pluginCacheDir) } : {}),
      ...(c.env && typeof c.env === 'object' ? c.env : {}),
    };
  }
}

/**
 * The objects a successful apply forgot (lifecycle destroy = false): they still exist and are no longer managed
 * @param {EngineContext} ctx @param {import('./contract').EngineDestructiveChange[]} changes
 */
async function reportForgotten(ctx, changes) {
  const forgotten = changes.filter(c => c.action === 'forget').map(c => c.address);
  if (forgotten.length) { await ctx.progress({ message: `forgotten, not deleted (they still exist, no longer managed): ${forgotten.join(', ')}`, status: 'info' }); }
}

/** @param {EngineContext} ctx */
function lockArgs(ctx) {
  const t = ctx.engineConfig.lockTimeout;
  return typeof t === 'string' ? [`-lock-timeout=${t}`] : [];
}

/** @param {EngineContext} ctx @param {Tool} tool */
function interruptNotice(ctx, tool) {
  return () => {
    void ctx.progress({ message: `interrupt: asked ${tool.flavor} to stop; waiting for it to save state and release the lock (interrupt again to stop at once)`, status: 'info' });
  };
}

function isLock(diags) {
  return diags.some(d => /state lock/i.test(d?.summary ?? ''));
}

/** Error diagnostics, the errored state file if one was written, and how to recover */
function failureText(what, ws, diags, r) {
  const counts = new Map();
  for (const d of diags.filter(x => x?.severity === 'error')) {
    const text = `${d.summary}${d.detail ? `: ${d.detail}` : ''}`;
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  const errors = [...counts].map(([text, n]) => (n > 1 ? `${text} (${n} times)` : text));
  const lines = [`${what} failed (exit ${r.code ?? r.signal})${r.interrupted ? ' after an interrupt' : ''}.`, ...(errors.length ? errors : [tail(r.stderr || r.stdout)])];
  const errored = path.join(ws.dir, 'errored.tfstate');
  if (fs.existsSync(errored)) { lines.push(`State could not be saved; it was written to ${errored}.`); }
  if (isLock(diags)) { lines.push(`Another operation holds the state lock. Once it is finished, run \`force-unlock <ID>\` in ${ws.dir} only if the lock is stale.`); }
  if (diags.some(d => /saved plan is stale/i.test(d?.summary ?? ''))) { lines.push('The state changed since the plan was made: deploy again.'); }
  lines.push(`Workspace: ${ws.dir}`);
  return lines.join('\n');
}

function tail(text) {
  return String(text).trim().split('\n').slice(-15).join('\n');
}

module.exports = { TerraformEngine };
