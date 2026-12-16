# The CDK CLI path: `cdk deploy` through a deployment engine

With an aws-cdk CLI that has deployment engines (an unreleased fork of aws/aws-cdk-cli:
[cdktn-io/aws-cdk-cli](https://github.com/cdktn-io/aws-cdk-cli/tree/seam/deployment-engine), branch `seam/deployment-engine`), the stacks this backend
synthesizes are listed, ordered, approved, deployed and destroyed by the usual commands: `cdk ls`, `cdk synth`,
`cdk deploy`, `cdk destroy`. The CLI hands each stack to a plugin, the **terraform engine** in [`engine/`](../engine),
which runs `terraform` or `tofu`. CloudFormation stacks keep the CLI's own code path.

This is a spike: the CLI fork is not published, and the engine contract may change.

## How it fits together

1. **Synth.** For every top-level stack, the synthesizer adds a `cdk:deployable` artifact to the cloud assembly's
   `manifest.json` (`bridge/src/synthesizer.ts`, `emitDeployables`), next to the existing
   `cdk.out/terraform/manifest.json`:

   | Field | Value |
   |---|---|
   | artifact id, `displayName` | the aws-cdk stack's artifact id and construct path, as for a CloudFormation stack |
   | `environment` | `aws://<account or unknown-account>/<provider region>` |
   | `dependencies` | the artifact ids of the stacks it depends on (the Terraform manifest's `dependencies`), plus its asset manifest |
   | `properties.engine` | `terraform` |
   | `properties.entry` | `terraform/stacks/<id>`, the synthesized stack directory, relative to the assembly |
   | `properties.stackName`, `tags` | the aws-cdk stack's name and tags |
   | `properties.engineProperties` | `requiredVersions` (from `settings.tf.json` / `settings.tofu.json`), `backend` type, declared `outputs` |

   On a pass with missing context nothing is written for the stack: the manifest lists `missing`, the CLI performs the
   lookups and runs the app again, as for CloudFormation stacks.
2. **Select.** The CLI lists and selects deployables with CloudFormation stacks (patterns, `--exclusively`, Stages)
   and orders them by `dependencies`.
3. **Publish assets.** The CLI builds and publishes the stack's file and Docker image assets from its
   `<id>.assets.json` before the engine starts on that stack, as for a CloudFormation stack ([Assets](#assets)).
4. **Deploy.** For each stack the engine:
   - checks the binary (`version`) against `requiredVersions`;
   - copies the stack directory into its **workspace**, `.cdk-engine/terraform/<account>/<region>/<stackName>/` under
     the project directory (never inside `cdk.out`);
   - runs `init`, then `plan -json -out=cdk-deploy.tfplan` and `show -json` of that plan;
   - turns the plan into the change the CLI asks you to approve (below);
   - after approval, runs `apply -json cdk-deploy.tfplan`: exactly the plan you approved. Resource events are shown as
     progress lines;
   - reads `output -json` and hands the outputs to the CLI, which prints them and writes `--outputs-file`.
5. **Destroy.** After the CLI's usual confirmation, in reverse dependency order: `plan -destroy -out=...`, then `apply`
   of that plan. A stack with no state, or with nothing in it, reports nothing to destroy. Retained resources
   (`lifecycle { destroy = false }`) are forgotten, not deleted. OpenTofu would exit 1 for that ("Destroy was successful
   but left behind forgotten instances"); the engine passes `-suppress-forget-errors` to every OpenTofu >= 1.12.0
   `apply`, so a destroy succeeds on both tools, as for CloudFormation. After any successful apply the engine lists the
   forgotten addresses (`forgotten, not deleted (...): <addresses>`).

### Approval

The engine's change goes through the CLI's own approval request, so `--require-approval never | any-change |
broadening` behaves as for CloudFormation stacks (`broadening` is the default):

- `broadening` (the default) asks only when the plan has a permission change (below). A plan without one, such as
  the Vpc showcase's 40 creates, is applied without a prompt and without showing the plan text.
- `any-change` shows the plan and asks for every plan that is not a no-op.
- `never` applies without asking and shows no plan text, only the progress lines of the apply.

- **No-op:** no resource or output change (data source reads do not count). Nothing is asked, nothing is applied.
- **Destructive:** deletes, replacements and `forget`s, by address. A forget (`lifecycle { destroy = false }`,
  [removal-policy.md](removal-policy.md)) is listed as `. <address> (forget; removed from state, the object is kept)`,
  a replacement that forgets the old object as `./+ <address> (replace; the old object is forgotten, not destroyed)`
  (action `forget`), and the summary ends `, N to forget`.
- **Permissions:** `broadening` when a created, updated or replaced resource is an IAM-like type (`*_iam_*`, policies,
  permissions, grants, security groups, KMS keys, ...) or changes an attribute named like a policy, principal,
  permission, grant or `assume_role*`. Deleting such resources alone is `non-broadening`. Unknown plan actions are
  `broadening`.
- **Rendering:** one line per resource change, the changed attributes of updates, output changes and the plan
  summary. Values the plan marks sensitive are shown as `(sensitive value)`; every string marked sensitive anywhere in
  the plan is also removed from the text, because marks do not always follow a value into derived attributes.
  Sensitive outputs are redacted in the printed outputs and in `--outputs-file`.

## Using it

Build the CLI fork (its `packages/aws-cdk/bin/cdk` runs from source) and the backend (`pnpm build`),
then in the project's `cdk.json`:

```json
{
  "app": "<repo>/bridge/node_modules/.bin/tsx <repo>/bridge/cli-app.ts a concrete",
  "plugin": ["<repo>/engine/index.js"],
  "engines": { "terraform": { "binary": "tofu", "cliConfigFile": "cli.tfrc" } }
}
```

`bridge/cli-app.ts <app> [variant]` runs a showcase app the way the CLI runs apps (the CLI chooses the outdir);
context `cliAppLookups=true` leaves its pre-filled lookup values out so that the CLI performs the lookups. The plugin
can also be given with `--plugin <repo>/engine/index.js`. Installed from its tarball (`pnpm pack` in `engine/`, package
`@cdktn/awscdk-engine`), give the absolute path of the installed package: the CLI resolves plugins from its own
location, not the project's ([engine/README.md](../engine/README.md) lists the layouts that work).

On a machine where `terraform` or `tofu` is managed by mise, give `binary` as an absolute path (for example
`$(mise where terraform@1.17.0)/terraform`): the `terraform`/`tofu` shims fail when no global version is set.

Engine settings (`engines.terraform` in `cdk.json`; relative paths are relative to the project directory):

| Setting | Meaning | Default |
|---|---|---|
| `binary` | `terraform`, `tofu`, or a path | env `TERRAFORM_BINARY_NAME`, else `terraform` |
| `cliConfigFile` | `TF_CLI_CONFIG_FILE` for every run (provider mirrors, plugin cache; README "Providers") | the environment's |
| `pluginCacheDir` | `TF_PLUGIN_CACHE_DIR` | the environment's |
| `providerOverrides` | `{ "<provider>": { ...arguments } }` written as `cdk_engine_override.tf.json` into each configuration of that provider (aliases kept), e.g. `endpoints` for a local emulator | none |
| `lockTimeout` | `-lock-timeout` for `plan` and `apply` | the tool's (`0s`) |
| `env` | extra environment variables for the tool | none |

Credentials and region settings come from the CLI's process environment (`AWS_*`), unchanged.

### Against the local emulator

No AWS account is needed: the emulator of the T1 tier ([emulator/README.md](../emulator/README.md)) answers every
call on `https://127.0.0.1:<port>`.

1. Start an emulator on a free port. The Vpc showcase (app A) needs the opt-in image: on the default pin
   (`aws-emulator:1.0.1163`) the EC2/VPC types are empty records, so a deploy "succeeds" without creating anything.

   ```sh
   lsof -nP -iTCP:47812 -sTCP:LISTEN || true          # must print nothing: the port is free
   EMULATOR_IMAGE=aws-emulator-cdktn:1.0.1163-cdktn.1 emulator/emu.sh start 47812
   eval "$(emulator/emu.sh env 47812)"                # AWS_ENDPOINT_URL, CA bundle, dummy credentials, region
   unset TF_CLI_CONFIG_FILE                           # the project's cliConfigFile is used instead
   export CDK_DISABLE_CLI_TELEMETRY=true              # see Interrupts
   ```

   `emu.sh env` points the AWS CLI and SDKs (so the CLI's own context lookups) at the emulator and unsets real
   credentials. `emulator/emu.sh stop 47812` removes that emulator when you are done.
2. In the project directory, a `cli.tfrc` that takes the cdktn-io providers from the repository's `plugins/` mirror
   (`emulator/setup.sh` or the README "Providers" section fills it):

   ```hcl
   disable_checkpoint = true
   provider_installation {
     filesystem_mirror {
       path    = "<repo>/plugins"
       include = ["registry.terraform.io/cdktn-io/cfncompat", "registry.opentofu.org/cdktn-io/*"]
     }
     direct {
       exclude = ["registry.terraform.io/cdktn-io/cfncompat", "registry.opentofu.org/cdktn-io/*"]
     }
   }
   ```
3. A `cdk.json` whose `providerOverrides` give every provider the endpoints it calls. These are the services listed
   in `emulator/lib/override.js` (`ENDPOINTS`); a provider configuration without them reaches real AWS endpoints:

   | Provider | `endpoints` keys |
   |---|---|
   | `awscc` | `cloudcontrolapi`, `iam`, `sts` |
   | `cfncompat` | `ec2`, `lambda`, `s3`, `secretsmanager`, `sns`, `ssm`, `sts` |

   ```json
   {
     "app": "<repo>/bridge/node_modules/.bin/tsx <repo>/bridge/cli-app.ts a concrete",
     "plugin": ["<repo>/engine/index.js"],
     "engines": {
       "terraform": {
         "binary": "/Users/me/.local/share/mise/installs/terraform/1.17.0/terraform",
         "cliConfigFile": "cli.tfrc",
         "providerOverrides": {
           "awscc": { "endpoints": {
             "cloudcontrolapi": "https://127.0.0.1:47812", "iam": "https://127.0.0.1:47812", "sts": "https://127.0.0.1:47812"
           } },
           "cfncompat": { "endpoints": {
             "ec2": "https://127.0.0.1:47812", "lambda": "https://127.0.0.1:47812", "s3": "https://127.0.0.1:47812",
             "secretsmanager": "https://127.0.0.1:47812", "sns": "https://127.0.0.1:47812", "ssm": "https://127.0.0.1:47812",
             "sts": "https://127.0.0.1:47812"
           } }
         }
       }
     }
   }
   ```

   For OpenTofu, set `binary` to the `tofu` install path (`$(mise where opentofu@1.13.2)/tofu`); nothing else changes.
4. Run `cdk ls`, `cdk deploy`, `cdk destroy` from the project directory with the CLI fork
   (`node <cli fork>/packages/aws-cdk/bin/cdk ...`).

`engine/e2e/run.sh` does all of this for the Vpc showcase with a fresh emulator.

### Several stacks: `cdk deploy --all`

An app with more than one top-level stack is deployed with `cdk deploy --all` (or by naming the stacks); the CLI
orders the stacks by their dependencies, deploys the producers first and destroys in reverse order with
`cdk destroy --all`. `bridge/cli-app.ts` runs only the showcase apps. For another app, run it the way the CLI runs any
app; the tier's own apps in `emulator/apps/` need `emulator/lib/preload.js`, which makes the app and the bridge share
one `aws-cdk-lib`. For the two-stack cross-stack app (Producer with an SQS queue, Consumer reading it through
`terraform_remote_state`; S3 state in the emulator's `tfstate` bucket):

```sh
aws s3api create-bucket --bucket tfstate             # once per emulator (state bucket of the app's S3 backend)
```

```json
{
  "app": "EMU=https://127.0.0.1:47812 node -r <repo>/bridge/node_modules/tsx/dist/cjs/index.cjs -r <repo>/emulator/lib/preload.js <repo>/emulator/apps/crossstack.ts cdk.out v1",
  "plugin": ["<repo>/engine/index.js"],
  "engines": { "terraform": { "binary": "...", "cliConfigFile": "cli.tfrc", "providerOverrides": { "...": "as above" } } }
}
```

The app takes the output directory as its first argument: give `cdk.out`, the CLI's default `--output`. Then
`cdk ls` lists `Producer` and `Consumer`, `cdk deploy --all` deploys Producer then Consumer, and
`cdk destroy --all --force` removes Consumer then Producer. Under the default `broadening` both stacks ask for
approval: the queue, the topic and the parameter have attributes named like a policy (`redrive_policy`, `policies`,
...). They are not set in the app, but awscc computes them, so the plan shows them as known after apply, and the
engine counts an unknown policy-named attribute as a permission change. Run the deploy at a terminal, or
pass `--require-approval never`. The empty state files stay in the `tfstate` bucket after the destroy.

### Assets

A stack with file or Docker image assets (`lambda.Code.fromAsset`, `DockerImageAsset`, ...) depends on its
`<id>.assets.json`, a standard asset manifest ([assets.md](assets.md)). `cdk deploy` builds and publishes those
assets with the CLI's own asset code (cdk-assets), then hands the stack to the engine; a failed build or publish
stops that stack and its dependants before any `plan`. Assets already in place are skipped; `--force` publishes them
again. `cdk publish-assets` (unstable) publishes without deploying.

- **Destinations:** the CDK bootstrap bucket `cdk-<qualifier>-assets-<account>-<region>` and ECR repository
  `cdk-<qualifier>-container-assets-<account>-<region>`. They must exist: `cdk bootstrap` creates them, or create a
  bucket and a repository of those names yourself. Without them the deploy fails with `No bucket named ...`.
- **Credentials:** the caller's, from the process environment, the same the engine uses. The manifest carries no
  publishing role and no bootstrap version requirement, so no role is assumed and no SSM parameter is read; the CLI
  reads the `CDKToolkit` stack only for its cross-account check, and treats a missing stack as allowed.

### Workspace and state

- The workspace holds the copied configuration, `.terraform/`, the lock file, the saved plan while a deployment is
  pending, and, with the default `local` backend, the state (`terraform.tfstate`). Run `terraform`/`tofu` there for
  state surgery.
- It is keyed on the stack name, account and region, as a CloudFormation stack is: renaming a construct id while
  keeping `stackName` keeps the state.
- The backend coordinates (type and settings from `cdk.tf.json`) are recorded in `.cdk-engine.json` at the first
  successful `init`. If they change later, the deployment is refused; the engine never runs `init -reconfigure` or
  `-migrate-state`. Migrate yourself in the workspace, or delete the recorded `backend` entry when the old state is empty.

### Interrupts

The tool runs in its own process group. A Ctrl-C reaches only the CLI, and the engine forwards exactly one SIGINT to
the tool: it stops gracefully, saves state and releases the lock. The stack then fails as a partial apply, and the
next `cdk deploy` plans the rest. A second Ctrl-C is forwarded too and stops the tool at once, as when run by hand.
This holds while the CLI has no SIGINT handler of its own, which is the case with CLI telemetry off. With telemetry on,
the CLI exits on its own handler; the tool still gets its one SIGINT and finishes stopping in the background.

## Checks

- `node --test engine/test/*.test.js`: plan interpretation on plan JSON recorded from real terraform 1.17.0 runs
  (`engine/test/record-plans.sh [<emulator port>]`): no-op, create-only, delete, replace, update with sensitive values,
  IAM role create and delete, a policy attribute in a non-IAM type, the 40-resource Vpc showcase; plus version
  constraints, workspace handling and interrupt forwarding.
- `engine/e2e/run.sh <outdir> [port] [terraform|tofu]`: the CLI fork and the plugin on the Vpc showcase (app A,
  concrete) against a fresh local emulator (`aws-emulator-cdktn` image, see `emulator/README.md`): `ls`, `synth`,
  approval without a terminal, an approved deploy at a terminal, a no-op deploy, an empty direct re-plan, destroy,
  then Ctrl-C during apply, lock and state checks, a deploy that finishes the rest, and destroy.
- `engine/e2e/assets.sh <outdir> [port] [terraform|tofu] [file|image]`: a Lambda from a file asset
  (`emulator/apps/lambda-asset.ts`) against a fresh emulator: a deploy before the bootstrap bucket exists fails before
  the engine runs; the deploy publishes the asset, applies, and an invoke of the function returns the asset's code; a
  second deploy publishes nothing; destroy. `image` adds a Docker image asset, whose push the emulator cannot take.

Results: [results.md](results.md#2026-12-09-the-cdk-cli-path).

## What does not work

- **Only with the CLI fork.** A stock CLI drops artifacts of an unknown type without a message and reports "This app
  contains no stacks" (read from the CLI's artifact factory; not run). The manifest keeps the schema version of aws-cdk-lib's bundled schema (55); the fork reads
  `cdk:deployable` at any version up to its own (56). With `TESTING_CDK=1` aws-cdk-lib validates the manifest it writes
  and rejects the type: do not set it when synthesizing through this backend.
- **Not supported for these stacks:** `cdk diff`, `drift`, `import`, `rollback`, hotswap, `--method=prepare-change-set`,
  stack parameters (`--parameters`; a `CfnParameter` without a default becomes a Terraform variable that the engine
  does not set) and `--tags` (stack tags are already on the resources). Mixed CloudFormation and Terraform apps are not
  tested.
- **Assets:** Docker image assets are built, logged in and pushed by the same code as for CloudFormation stacks, but
  no push has completed here: the emulator's repository URI has no port. Publishing roles are not used (none in the
  manifest). Nothing removes old assets, and `cdk gc` must not run in an account with these stacks: it counts an asset
  as in use only when a CloudFormation template mentions it, so it would tag and later delete their assets.
- **Destroy shows no plan before its confirmation:** the CLI asks once, for all stacks, before the engine computes the
  destroy plans.
- **Cross-stack references with the local backend** read the producer's state at a path relative to the consumer's
  stack directory (`../<producer id>/terraform.tfstate`). In engine workspaces that resolves only when the producer's
  stack name equals its artifact id and both stacks share account and region. Not tested; use the `s3` backend
  option for apps with cross-stack references.
- **Interrupts and in-flight resources:** on the graceful stop the awscc provider stops waiting for its Cloud Control
  requests in flight; the requests themselves run on to completion. The provider saves the identifier of the last
  request status it polled (it polls at once, then after at least 5 s, with growing delays), so the resource is saved in
  state as tainted when that poll already named it. The next `cdk deploy` replaces it. In two live runs on AWS
  (Terraform 1.17.0) nothing was left outside state. A Ctrl-C after the resource exists but before the next poll
  names it, which on AWS means the first seconds of a create, was not tried there and could still leave a resource
  outside state; removing such leftovers is manual.
  On the local emulator (`aws-emulator-cdktn` image) this window is wider, and resources were left behind. The cause is
  our Cloud Control-to-CloudFormation patch, not the emulator or the tool. Up to `1.0.1029-cdktn.2` a stack-provisioned
  type such as an Elastic IP or internet gateway named no identifier while in progress. `1.0.1163-cdktn.1` names it as
  soon as the resource exists, but the shadow stack creates the resource only 3 to 5 s after the request. A Ctrl-C
  before the next poll still leaves that resource outside state ([results.md](results.md#2026-12-09-emulator-101163)).
- **No provider lock file management:** each workspace keeps the `.terraform.lock.hcl` its first `init` wrote; there is
  no project-level lock file and no `-lockfile=readonly` mode for CI.
- **No credential hand-off:** the CLI resolves the stack's environment but gives no credentials to the engine; the
  tool and its providers use the process environment. Deploy roles (`assumeRoleArn`) are not used.
