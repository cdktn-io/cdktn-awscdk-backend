// @ts-check
'use strict';
const { run } = require('./process');

/**
 * @typedef {{ bin: string, flavor: 'terraform' | 'opentofu', version: string }} Tool
 */

/**
 * The binary to run: engine config `binary` (cdk.json), else TERRAFORM_BINARY_NAME (as cdktn reads it), else `terraform`
 * @param {Record<string, unknown>} config @param {NodeJS.ProcessEnv} env
 */
function binaryName(config, env) {
  return typeof config.binary === 'string' && config.binary ? config.binary : env.TERRAFORM_BINARY_NAME || 'terraform';
}

/**
 * Asks the binary what it is (`version`): Terraform or OpenTofu, and which version
 * @param {string} bin @param {NodeJS.ProcessEnv} env @returns {Promise<Tool>}
 */
async function probe(bin, env) {
  const r = await run(bin, ['version'], { cwd: process.cwd(), env });
  const m = /^(OpenTofu|Terraform) v(\d+\.\d+\.\d+\S*)/m.exec(r.stdout);
  if (r.code !== 0 || !m) {
    throw new Error(`'${bin} version' did not report a Terraform or OpenTofu version (exit ${r.code}): ${(r.stdout + r.stderr).trim().slice(0, 300)}`);
  }
  return { bin, flavor: m[1] === 'OpenTofu' ? 'opentofu' : 'terraform', version: m[2] };
}

/**
 * Throws unless the tool satisfies the constraint the stack was synthesized with (engineProperties.requiredVersions)
 * @param {Tool} tool @param {unknown} requiredVersions
 */
function checkVersion(tool, requiredVersions) {
  const constraint = requiredVersions && typeof requiredVersions === 'object' ? /** @type {any} */ (requiredVersions)[tool.flavor] : undefined;
  if (typeof constraint === 'string' && !satisfies(tool.version, constraint)) {
    throw new Error(`${tool.bin} is ${tool.flavor} ${tool.version}, but the stack requires ${tool.flavor} ${constraint}`);
  }
}

/** @param {string} v @returns {number[]} */
function parts(v) {
  return v.split('-')[0].split('.').map(n => Number(n) || 0);
}

/** @param {number[]} a @param {number[]} b */
function compare(a, b) {
  for (let i = 0; i < 3; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) { return Math.sign(d); }
  }
  return 0;
}

/**
 * Terraform version constraint syntax: comma-separated `=`, `!=`, `>`, `>=`, `<`, `<=`, `~>`
 * @param {string} version @param {string} constraint
 */
function satisfies(version, constraint) {
  const v = parts(version);
  return constraint.split(',').map(c => c.trim()).filter(Boolean).every((c) => {
    const m = /^(=|!=|>=|<=|>|<|~>)?\s*v?(\d+(?:\.\d+){0,2})/.exec(c);
    if (!m) { throw new Error(`cannot read version constraint '${c}'`); }
    const op = m[1] ?? '=';
    const want = parts(m[2]);
    const cmp = compare(v, want);
    switch (op) {
      case '=': return cmp === 0;
      case '!=': return cmp !== 0;
      case '>': return cmp > 0;
      case '>=': return cmp >= 0;
      case '<': return cmp < 0;
      case '<=': return cmp <= 0;
      default: {
        // ~> 1.2 allows 1.x from 1.2; ~> 1.2.3 allows 1.2.x from 1.2.3
        const n = m[2].split('.').length;
        const upper = n === 1 ? [want[0] + 1] : n === 2 ? [want[0] + 1, 0, 0] : [want[0], want[1] + 1, 0];
        return cmp >= 0 && compare(v, upper) < 0;
      }
    }
  });
}

/**
 * OpenTofu exits 1 after a destroy that forgets objects (lifecycle destroy = false) unless given
 * `-suppress-forget-errors` (OpenTofu 1.12.0+, apply and destroy); Terraform exits 0 and has no such flag.
 * @param {Tool} tool @returns {string[]}
 */
function forgetArgs(tool) {
  return tool.flavor === 'opentofu' && satisfies(tool.version, '>= 1.12.0') ? ['-suppress-forget-errors'] : [];
}

module.exports = { binaryName, probe, checkVersion, satisfies, forgetArgs };
