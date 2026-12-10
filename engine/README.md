# @cdktn/awscdk-engine

A CDK CLI plugin that registers the `terraform` deployment engine: it deploys and destroys the `cdk:deployable`
artifacts that [`@cdktn/awscdk-backend`](../bridge/README.md) writes into the cloud assembly, by running `terraform`
or `tofu` on each synthesized stack. CloudFormation stacks keep the CLI's own code path.

It needs a CDK CLI with deployment engines (`registerDeploymentEngineAlpha`), which only the unreleased fork
[cdktn-io/aws-cdk-cli](https://github.com/cdktn-io/aws-cdk-cli/tree/seam/deployment-engine) has. A stock CLI fails
to load it with `this CDK CLI has no deployment engine support`. Plain CommonJS on Node built-ins: no dependencies,
no build. Not published; `pnpm pack` this directory and install the tarball (with npm or any other client).

What the engine does (workspaces, approval, outputs, interrupts) and its settings (`engines.terraform` in `cdk.json`)
are in [docs/cli.md](../docs/cli.md).

## Loading the plugin

The CLI reads the `plugin` list of `cdk.json` (or `--plugin <spec>`) and loads each entry with `require.resolve(spec)`
**from the CLI's own install location**, not from the project directory. So:

| Layout | `plugin` entry | Works |
|---|---|---|
| plugin installed in the project (`npm install <tarball>`), any CLI | absolute path: `"/path/to/project/node_modules/@cdktn/awscdk-engine"` | yes |
| any CLI, with `NODE_PATH=/path/to/project/node_modules` in the environment | `"@cdktn/awscdk-engine"` | yes |
| CLI and plugin installed in the same `node_modules` tree (both project dependencies, run with `npx cdk`; or both global with `npm install -g`) | `"@cdktn/awscdk-engine"` | yes, by Node resolution from the CLI's directory (not exercised: the CLI fork is not packaged) |
| CLI run from elsewhere (a fork checkout, a global install) and plugin only in the project | `"@cdktn/awscdk-engine"` | no: `PluginResolveFailed: Cannot find module` |
| any | relative path, e.g. `"./node_modules/@cdktn/awscdk-engine"` | no: resolved against the CLI's directory |

A `cdk.json` for the first layout:

```json
{
  "app": "npx tsx main.ts",
  "plugin": ["/path/to/project/node_modules/@cdktn/awscdk-engine"],
  "engines": { "terraform": { "binary": "terraform" } }
}
```

`cdk ls -v` prints `Loading plug-in: <resolved path> from <spec>`.

## Development

`pnpm install` at the repository root (TypeScript and Node types, for the type check only; this package's lock file
is `pnpm-lock.yaml`), then `pnpm test` (unit tests on recorded plans) and `pnpm typecheck` here. `e2e/run.sh` packs
this directory, installs the tarball with npm into a scratch project, as a consumer would, and deploys a showcase
app through the CLI fork against the local emulator ([docs/cli.md](../docs/cli.md)).

## Licence

Apache-2.0.
