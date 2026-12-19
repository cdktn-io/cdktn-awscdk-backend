// @ts-check
'use strict';
const fs = require('fs');
const path = require('path');

/** Engine-owned files in a workspace; a synthesized stack directory must not contain them */
const META = '.cdk-engine.json';
const OVERRIDE = 'cdk_engine_override.tf.json';
const OWNED = new Set([META, OVERRIDE, '.terraform', '.terraform.lock.hcl', 'terraform.tfstate', 'terraform.tfstate.backup', 'errored.tfstate']);

/**
 * @typedef {{ dir: string, backend: { type: string, config: Record<string, unknown> }, stateFile?: string }} Workspace
 */

/**
 * Copies the synthesized stack directory (read-only, in the cloud assembly) into the stack's workspace, replacing the
 * previous copy and keeping `.terraform/`, the lock file and local state. Refuses when the backend coordinates differ
 * from the ones recorded at the last init: the engine never moves state.
 * @param {import('./contract').EngineStack} stack @param {import('./contract').EngineContext} ctx @returns {Workspace}
 */
function prepareWorkspace(stack, ctx) {
  const dir = ctx.workspaceDirectory;
  checkEntry(stack);
  fs.mkdirSync(dir, { recursive: true });
  const meta = readMeta(dir);
  for (const name of meta.files ?? []) { fs.rmSync(path.join(dir, name), { recursive: true, force: true }); }

  const files = fs.readdirSync(stack.entryPath).filter(n => n !== 'metadata.json');
  const clash = files.filter(n => OWNED.has(n) || n.endsWith('.tfplan'));
  if (clash.length) { throw new Error(`${stack.displayName}: the synthesized stack directory contains engine-owned files: ${clash.join(', ')}`); }
  for (const name of files) { fs.cpSync(path.join(stack.entryPath, name), path.join(dir, name), { recursive: true }); }
  writeMeta(dir, { ...meta, files });

  const config = JSON.parse(fs.readFileSync(path.join(dir, 'cdk.tf.json'), 'utf8'));
  writeProviderOverride(dir, config, ctx.engineConfig.providerOverrides);
  const backend = backendOf(config);
  if (meta.backend && !sameJson(meta.backend, backend)) {
    throw new Error(`${stack.displayName}: the Terraform backend changed from ${JSON.stringify(meta.backend)} to ${JSON.stringify(backend)} `
      + `since the last deployment from ${dir}. The engine does not move state: migrate it yourself (\`init -migrate-state\` in that directory), `
      + `or remove "backend" from ${path.join(dir, META)} if the old state holds nothing`);
  }
  return { dir, backend, stateFile: localStateFile(dir, backend) };
}

/** @param {import('./contract').EngineStack} stack */
function checkEntry(stack) {
  if (!fs.existsSync(stack.entryPath) || !fs.statSync(stack.entryPath).isDirectory()) {
    throw new Error(`${stack.displayName}: entry ${stack.entry} is not a directory in the cloud assembly`);
  }
}

/** The backend the synthesized stack declares, read from the cloud assembly (no workspace needed) @param {import('./contract').EngineStack} stack */
function entryBackend(stack) {
  checkEntry(stack);
  return backendOf(JSON.parse(fs.readFileSync(path.join(stack.entryPath, 'cdk.tf.json'), 'utf8')));
}

/** The local backend's state file, relative paths anchored in the workspace; undefined for a remote backend */
function localStateFile(/** @type {string} */ dir, /** @type {Workspace['backend']} */ backend) {
  return backend.type === 'local' ? path.resolve(dir, String(backend.config.path ?? 'terraform.tfstate')) : undefined;
}

/** Records the backend coordinates once `init` succeeded with them @param {Workspace} ws */
function recordBackend(ws) {
  writeMeta(ws.dir, { ...readMeta(ws.dir), backend: ws.backend });
}

/** @param {any} config */
function backendOf(config) {
  const backends = Object.entries(config.terraform?.backend ?? {});
  if (backends.length > 1) { throw new Error('more than one backend block in cdk.tf.json'); }
  const [type, settings] = backends[0] ?? ['local', {}];
  return { type, config: /** @type {Record<string, unknown>} */ (settings ?? {}) };
}

/**
 * Engine config `providerOverrides`: { <provider>: { ...arguments } } merged into each configuration of that provider
 * (aliases kept), e.g. endpoints for a local emulator. Written as an override file, so the synthesized file is untouched.
 * @param {string} dir @param {any} config @param {unknown} overrides
 */
function writeProviderOverride(dir, config, overrides) {
  const file = path.join(dir, OVERRIDE);
  fs.rmSync(file, { force: true });
  if (!overrides || typeof overrides !== 'object') { return; }
  /** @type {Record<string, any[]>} */
  const provider = {};
  for (const [name, blocks] of Object.entries(config.provider ?? {})) {
    const extra = /** @type {any} */ (overrides)[name];
    if (!extra) { continue; }
    provider[name] = (Array.isArray(blocks) ? blocks : [blocks]).map(b => ({ ...(b.alias ? { alias: b.alias } : {}), ...extra }));
  }
  if (Object.keys(provider).length) { fs.writeFileSync(file, JSON.stringify({ provider }, null, 1) + '\n'); }
}

/** Whether local state exists and holds at least one resource @param {Workspace} ws */
function hasLocalResources(ws) {
  if (!ws.stateFile || !fs.existsSync(ws.stateFile)) { return false; }
  const state = JSON.parse(fs.readFileSync(ws.stateFile, 'utf8'));
  return (state.resources ?? []).some(r => r.mode === 'managed');
}

/** @param {string} dir @returns {{ files?: string[], backend?: any }} */
function readMeta(dir) {
  const file = path.join(dir, META);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

/** @param {string} dir @param {object} meta */
function writeMeta(dir, meta) {
  fs.writeFileSync(path.join(dir, META), JSON.stringify(meta, null, 1) + '\n');
}

/** @param {unknown} a @param {unknown} b */
function sameJson(a, b) {
  const canon = (v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])]))
    : Array.isArray(v) ? v.map(canon) : v;
  return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
}

module.exports = { prepareWorkspace, recordBackend, hasLocalResources, backendOf, entryBackend, localStateFile, writeProviderOverride };
