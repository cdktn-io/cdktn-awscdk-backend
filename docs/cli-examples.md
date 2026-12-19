# CDK CLI path: worked examples

Examples for [cli.md](cli.md): one stack against the local emulator, several stacks with `cdk deploy --all`, and the
checks that cover the path.

## Against the local emulator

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

## Several stacks: `cdk deploy --all`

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
  second deploy publishes nothing; destroy. `image` adds a Docker image asset, whose push the emulator cannot take (it passes on AWS, see
  [results-history-3.md](results-history-3.md#2026-12-16-docker-image-asset-on-aws)).

Results: [results-history-1.md](results-history-1.md#2026-12-09-the-cdk-cli-path).
