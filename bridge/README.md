# @cdktn/awscdk-backend

A synthesis backend for aws-cdk: unmodified `aws-cdk-lib` constructs synthesize to Terraform/OpenTofu JSON
(`cdk.out/terraform/stacks/<stack>/cdk.tf.json`) through cdktn and the `cdktn-io/awscc` provider, instead of a
CloudFormation template. A proof of concept: not published, no stability promise. The repository
[README](../README.md) describes the architecture, the mappings and the results.

```ts
import * as cdk from 'aws-cdk-lib';
import { CdktnSynthesisBackend } from '@cdktn/awscdk-backend';

const app = new cdk.App({ synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1' }) });
// ... stacks and constructs as usual
app.synth();
```

Exports: `CdktnSynthesisBackend`, `toCdk`, `terraformStackFor`, `resourceFor`, `reportFor`.

## Dependencies

All four are peer dependencies, resolved by normal Node resolution from where this package is installed. None of
them is on npm in the form needed:

| Peer | Range | Needed form |
|---|---|---|
| `aws-cdk-lib` | `^2.278.0` | a build of the aws-cdk fork with the synthesis-backend seam and `requestedStackSynthesizer` ([cdktn-io/aws-cdk#1](https://github.com/cdktn-io/aws-cdk/pull/1)). Stock aws-cdk-lib satisfies the range but has no seam: the backend's constructor refuses it |
| `cdktn` | `^0.26.0-awscdkbridge.6` | cdktn core with the unmerged hosted-synthesis changes ([cdk-terrain#653](https://github.com/open-constructs/cdk-terrain/pull/653); README "Prerequisites") |
| `@cdktn/awscc` | `>=0.0.0` | a cdktn-awscc `pnpm package` build of [cdktn-awscc#17](https://github.com/cdktn-io/cdktn-awscc/pull/17) (`AwsccProvider`) that ships the bridge data (below) |
| `constructs` | `^10.5.0` | stock |

`@cdktn/awscc` 0.0.0 declares `cdktn@^0.25.1` as its peer, which no `0.26.0` prerelease satisfies, so a project
that installs the patched core needs an npm override (`$cdktn` is the root project's own `cdktn`):

```json
"overrides": { "@cdktn/awscc": { "cdktn": "$cdktn" } }
```

With pnpm, accept the version instead (`pnpm-workspace.yaml`, as this repository does):
`peerDependencyRules: { allowedVersions: { "@cdktn/awscc>cdktn": 0.26.0-awscdkbridge.6 } }`.

### awscc classes and bridge data

`src/awscc.ts` is the one place that locates them. By default:

- the typed classes: `@cdktn/awscc/<module>` (for example `@cdktn/awscc/aws-s3`), loaded on first use per module;
- their `fromCfn` runtime: `@cdktn/awscc/bridge`;
- the bridge data (CloudFormation type → awscc class, property and attribute names; format 1): `@cdktn/awscc/bridge-data`,
  which resolves to its `index.json`, with the module files next to it.

Two environment variables override this for local development:

| Variable | Points at |
|---|---|
| `CDKTN_AWSCC_BRIDGE_DATA` | a directory written by cdktn-awscc's `pnpm bridge-data <dir>` |
| `CDKTN_AWSCC_GENERATED` | a cdktn-awscc `generated/` tree; the runtime (`_from-cfn`) is loaded from it too. TypeScript sources need `tsx` |

### TypeScript consumers

The declarations import `@cdktn/awscc/bridge` types through its `exports` map: use `moduleResolution` `node16`,
`nodenext` or `bundler`, or `skipLibCheck`.

## Development

From the repository root, pack the local builds of the three unpublished dependencies into `local-packages/`
(`scripts/local-deps.sh`, README "Prerequisites"), then `pnpm install` at the root (the workspace), and in this
directory:

```sh
pnpm build                      # tsc -> lib/
pnpm test                       # unit tests (resolver, vendored id hashing)
pnpm probes                     # build, then every probe case (probes*.ts), about 10 s
pnpm typecheck                  # src, apps, the runners and the probes
```

A probe case synthesizes a small app and has two tests: *keeps its meaning* compares the result with
`evidence/probes/<file>.json`, ignoring what does not change the infrastructure (the header of
`test/semantic/compare.ts` lists it), and *keeps its addresses* compares resource addresses, variables and outputs
exactly with `<file>.addresses.json`, because a changed address destroys and recreates the resource. After `pnpm build`:

```sh
node --import tsx --test --test-name-pattern='^nested cond-output-read$' probes-nested.ts    # one case
PROBE_UPDATE=nested/cond-output-read node --import tsx --test probes-nested.ts               # accept its new meaning
PROBE_UPDATE_ADDRESSES=nested/cond-output-read node --import tsx --test probes-nested.ts     # accept its new addresses
```

Name the cases that a change is meant to affect (`<set>/*` for a whole set) and review every changed golden line. A new
loss, warning or refusal needs an entry in `test/semantic/messages.ts`.

This package's `pnpm-lock.yaml` is not committed: it records the local tarballs' integrity, which changes with every
rebuild. The showcase runners, probes and the coverage harness load the built `lib/` (`pnpm build` first).
`pnpm pack` builds and packs `lib/`, this README and the licence.

## Licence

Apache-2.0. `src/uniqueid.ts` is copied from aws-cdk (Apache-2.0); `src/gen/` is generated by `cdktn get`.
