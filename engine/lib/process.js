// @ts-check
'use strict';
const { spawn } = require('child_process');

/**
 * @typedef {{ code: number | null, signal: string | null, stdout: string, stderr: string, interrupted: boolean }} RunResult
 * @typedef {{ cwd: string, env: NodeJS.ProcessEnv, signal?: AbortSignal, onJson?: (msg: any) => void | Promise<void>,
 *   onInterrupt?: () => void }} RunOptions
 */

/**
 * Runs the binary to completion. The child gets its own process group, so a Ctrl-C in the terminal reaches only the
 * CLI, which forwards exactly one SIGINT per interrupt: the first makes terraform/tofu stop gracefully (state saved,
 * lock released), a second one makes it exit at once, as when run by hand.
 * @param {string} bin @param {string[]} args @param {RunOptions} options @returns {Promise<RunResult>}
 */
function run(bin, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: options.cwd, env: options.env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let stdout = '';
    let stderr = '';
    let pending = '';
    let interrupted = false;
    let lastForward = 0;
    let jsonChain = Promise.resolve();

    // the CLI's SIGINT and its abort signal may both report the same interrupt: one forward per second
    const forward = () => {
      if (child.exitCode !== null || child.pid === undefined || Date.now() - lastForward < 1000) { return; }
      lastForward = Date.now();
      interrupted = true;
      options.onInterrupt?.();
      try { process.kill(child.pid, 'SIGINT'); } catch { /* already gone */ }
    };
    process.on('SIGINT', forward);
    options.signal?.addEventListener('abort', forward);
    const cleanup = () => {
      process.removeListener('SIGINT', forward);
      options.signal?.removeEventListener('abort', forward);
    };

    const onLine = (line) => {
      if (!options.onJson || !line.startsWith('{')) { return; }
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      const onJson = options.onJson;
      jsonChain = jsonChain.then(() => onJson(msg)).catch(() => undefined);
    };
    child.stdout.on('data', (d) => {
      const text = d.toString();
      stdout += text;
      pending += text;
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      lines.forEach(onLine);
    });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (e) => {
      cleanup();
      const err = /** @type {NodeJS.ErrnoException} */ (e);
      reject(err.code === 'ENOENT'
        ? new Error(`cannot run '${bin}': not found. Set "binary" under engines.terraform in cdk.json, or TERRAFORM_BINARY_NAME`)
        : e);
    });
    child.on('close', (code, signal) => {
      cleanup();
      if (pending) { onLine(pending); }
      void jsonChain.then(() => resolve({ code, signal, stdout, stderr, interrupted }));
    });
  });
}

module.exports = { run };
