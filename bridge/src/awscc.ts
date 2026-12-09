/**
 * Where the awscc classes, their `fromCfn` runtime and the bridge data come from. The only module that knows.
 *
 * Default: the `@cdktn/awscc` package, resolved from this package's location like any other dependency:
 *   - classes:     `@cdktn/awscc/<module>` (e.g. `@cdktn/awscc/aws-s3`)
 *   - runtime:     `@cdktn/awscc/bridge` (`hydrateFromCfn`, `cfnShapeOf`, `CfnShapeError`, ...)
 *   - bridge data: `@cdktn/awscc/bridge-data` (its `index.json`; the module files sit next to it)
 * Overrides for local development (absolute or cwd-relative directories):
 *   - CDKTN_AWSCC_BRIDGE_DATA: a `pnpm bridge-data <dir>` output directory
 *   - CDKTN_AWSCC_GENERATED: a cdktn-awscc `generated/` tree (`_from-cfn` and `<module>/`); the runtime is loaded from it
 *     as well, so the classes and the runtime they were generated with stay one instance. TypeScript sources need tsx.
 */
import * as fs from 'fs';
import * as path from 'path';
import type * as FromCfn from '@cdktn/awscc/bridge';

export const BRIDGE_DATA_ENV = 'CDKTN_AWSCC_BRIDGE_DATA';
export const GENERATED_ENV = 'CDKTN_AWSCC_GENERATED';
/** the bridge data format this backend reads (`formatVersion` of index.json, cdktn-awscc docs/bridge-data.md) */
export const BRIDGE_DATA_FORMAT = 1;

const envDir = (name: string) => (process.env[name] ? path.resolve(process.env[name] as string) : undefined);

function resolveOrExplain(request: string, override: string): string {
  try {
    return require.resolve(request);
  } catch (e: any) {
    throw new Error(`[cdktn-bridge] cannot resolve ${request} (${e.code ?? e.message}): install an @cdktn/awscc build that ships it `
      + `(it is a peer dependency of @cdktn/awscdk-backend), or set ${override} (README "Dependencies")`);
  }
}

/** the directory holding the bridge data's index.json and module files */
export function bridgeDataDir(): string {
  return envDir(BRIDGE_DATA_ENV) ?? path.dirname(resolveOrExplain('@cdktn/awscc/bridge-data', BRIDGE_DATA_ENV));
}

/** the bridge data's index.json, checked for the format this backend reads */
export function readBridgeDataIndex(dir = bridgeDataDir()): any {
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  if (index.formatVersion !== BRIDGE_DATA_FORMAT) {
    throw new Error(`[cdktn-bridge] bridge data in ${dir} has format ${index.formatVersion}, this backend reads format ${BRIDGE_DATA_FORMAT}`);
  }
  return index;
}

/** the `fromCfn` runtime the awscc classes use */
export function loadFromCfn(): typeof FromCfn {
  const dir = envDir(GENERATED_ENV);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(dir ? path.join(dir, '_from-cfn') : resolveOrExplain('@cdktn/awscc/bridge', GENERATED_ENV));
}

/** the exports of one awscc module (`aws-s3`, ...): its Cc* classes */
export function loadAwsccModule(module: string): Record<string, any> {
  const dir = envDir(GENERATED_ENV);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(dir ? path.join(dir, module) : resolveOrExplain(`@cdktn/awscc/${module}`, GENERATED_ENV));
}
