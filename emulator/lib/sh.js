/** Process helpers for the T1 runner: logged commands, the aws CLI against the emulator, Terraform/OpenTofu. */
const fs = require('fs');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const TOOLS = { terraform: { spec: 'terraform@1.17.0', bin: 'terraform' }, tofu: { spec: 'opentofu@1.13.2', bin: 'tofu' } };
const binCache = {};
function toolBin(tool) {
  const t = TOOLS[tool];
  if (!t) throw new Error(`unknown tool ${tool} (terraform|tofu)`);
  return binCache[tool] ??= execFileSync('mise', ['x', t.spec, '--', 'which', t.bin], { encoding: 'utf8' }).trim();
}

/** run, append stdout+stderr to logFile, return { code, out } */
function run(cmd, args, { cwd, env, logFile, input, timeoutMs = 900000 } = {}) {
  const r = spawnSync(cmd, args, { cwd, env, input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: timeoutMs });
  const out = (r.stdout || '') + (r.stderr || '') + (r.error ? `\n${r.error}` : '');
  if (logFile) fs.appendFileSync(logFile, `$ ${path.basename(cmd)} ${args.join(' ')}\n${out}\n[exit ${r.status}]\n`);
  return { code: r.status === null ? -1 : r.status, out, stdout: r.stdout || '' };
}

/** the aws CLI against the emulator only: refuses any other endpoint */
function aws(env, args, opts = {}) {
  if (!/^https:\/\/127\.0\.0\.1:\d+$/.test(env.AWS_ENDPOINT_URL || '')) throw new Error('refusing: AWS_ENDPOINT_URL is not the local emulator');
  return run('aws', [...args, '--no-cli-pager'], { env, ...opts });
}
function awsJson(env, args, opts) {
  const r = aws(env, [...args, '--output', 'json'], opts);
  if (r.code !== 0) throw new Error(`aws ${args.slice(0, 2).join(' ')} failed: ${r.out.trim().slice(0, 400)}`);
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
}

/** first Terraform/OpenTofu diagnostic of a log: the `Error:` line and the next detail line */
function firstError(text) {
  const lines = String(text).split('\n').map(l => l.replace(/^[│╷╵]\s?/, ''));
  const i = lines.findIndex(l => /^Error: /.test(l.trim()));
  if (i < 0) return null;
  // skip the config snippet (`on x line n`, `with ...`, `12: ...`) and keep the provider's own message
  const detail = [];
  for (const l of lines.slice(i + 1).map(x => x.trim())) {
    if (/^Error: /.test(l) || l === '' && detail.length >= 2) break;
    if (!l || /^with |^on .* line \d+|^\d+:|^[{}\],]+$/.test(l)) continue;
    detail.push(l);
    if (detail.length >= 6) break;
  }
  return `${lines[i].trim()} | ${detail.join(' ')}`.slice(0, 600);
}

module.exports = { run, aws, awsJson, toolBin, firstError, TOOLS };
