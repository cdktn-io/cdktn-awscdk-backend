# Test tiers and commands

Reference for [SKILL.md](SKILL.md): what each tier asserts on, how to run it,
what it needs, and whether CI runs it. This is the part that changes when
scripts, pins, or `.github/workflows/ci.yml` change; check it against them when
in doubt. Version pins (Node 22, terraform 1.17.0, OpenTofu 1.13.2, awscc
1.112.1, cfncompat 0.4.0) are in `README.md` "Prerequisites".

The forks (aws-cdk seam, patched cdktn core, `@cdktn/awscc` with bridge data)
are unpublished. Every tier that synthesizes through the bridge needs them as
tarballs in `local-packages/` (`scripts/local-deps.sh`), `pnpm install` at the
root, and `pnpm build`: the probes, runners and harnesses load the built
`bridge/lib/`, not `src/`. Testing `src/` changes without a build tests stale
code.

## 1. Static

- **Definition:** compile-time gates: `tsc` over the bridge's `src`, apps,
  runners and the probes; the engine's type check against `lib/contract.d.ts`;
  `pnpm pack --dry-run` of the engine.
- **Asserts on:** types and the packed file list. Nothing at runtime.
- **Run:** `pnpm typecheck` and `pnpm build` at the root.
- **Needs:** the forks for the bridge; nothing for the engine.
- **CI:** the engine's type check and pack only. The bridge's build and
  typecheck do not run (unpublished forks).

## 2. Unit

- **Definition:** `node --test` suites of one package through its module
  entry: `bridge/test/*.test.ts` (resolver, physical names, vendored id
  hashing, and the probes' comparison in `semantic.test.ts`), `bridge/test/forks/*.test.ts` (synthesizer options, pipelines,
  provider version), `engine/test/*.test.js` (plan interpretation on recorded
  plan JSON, workspace, process, `destroy()`), `emulator/test/*.test.js` (guard,
  image pin, known gaps).
- **Asserts on:** return values and thrown errors of the module under test;
  for the engine, its reading of real recorded `terraform show -json` output
  (`engine/test/fixtures/`, recorded by `engine/test/record-plans.sh`).
- **Run:** `pnpm test` at the root, or per package, e.g.
  `node --test emulator/test/*.test.js`; `cd bridge && pnpm test`.
- **Needs:** nothing for engine and emulator; `bridge/test/forks` needs the
  forks; `bridge/test/*.test.ts` runs on stock packages
  (`bridge/test/stock`), where `awscc.test.ts` takes its not-installed branch.
- **CI:** engine (all), the bridge stock suite (not `test/forks`), emulator.

## 3. Synth-contract

- **Definition:** a CDK app goes in, the bridge synthesizes, and the test reads
  what came out: `cdk.tf.json`, the asset manifest, `manifest.json`
  (`cdk:deployable`), `reportFor` (mappings, losses, warnings), or the synth
  error. The probes (`bridge/probes*.ts`, goldens in `bridge/evidence/probes/`),
  the showcase runners (`run.ts`, `run-fromcfn.sh`, `compare*.js`) and the
  coverage harness (`coverage/`) are this tier.
- **Asserts on:** a property of the Terraform configuration or report, or the
  error category and construct path of a refused synth. Each probe case is two
  `node:test` cases: its meaning (`bridge/test/semantic/compare.ts` says what
  counts as equal) and, exactly, its resource addresses, variables and outputs.
  `compare.js` checks per-type counts and
  property counterparts, but prints to stdout and nothing diffs its output.
- **Run:** `pnpm probes` (18 sets, 349 cases, about 10 s with the build). One
  case, after a build: `cd bridge && node --import tsx --test
  --test-name-pattern='^<set> <case>$' probes-<set>.ts`. Accepting a change:
  `bridge/README.md`.
  Coverage: `COV_FORK=<fork> bash ../coverage/run-all.sh` (about 20 minutes).
- **Needs:** the forks and a build. No terraform, no AWS.
- **CI:** no. CI runs only the tests of the comparison itself and of the
  goldens' form (`bridge/test/semantic.test.ts`, tier 2).

## 4. Tool-validate

- **Definition:** `terraform validate` and `tofu validate` (and `console`
  evaluation) of synthesized output: `bridge/validate*.sh`,
  `eval-conditions.sh`, `eval-canon*.sh`, `eval-nested.sh`.
- **Asserts on:** both tools accepting the configuration against the real
  provider schemas; for `eval-*`, the evaluated value of a rendered
  expression against CloudFormation semantics.
- **Run:** e.g. `./validate.sh out/b b`, `./eval-conditions.sh lib`.
- **Needs:** synth output (tier 3), mise-installed terraform and tofu,
  cfncompat in `plugins/`, awscc from the registry (network).
- **CI:** no. The `validate*.sh` scripts print `init exit N` / `validate exit
  N` and always exit 0; nothing compares them with `evidence/*/validate.txt`.
  Read the exit lines yourself.

## 5. Plan

- **Definition:** a plan or a local apply that reads plan actions:
  `plan.sh`/`plan3.sh` (read-only plan against AWS), and the stand-in
  end-to-end scripts `e2e-remote-state.sh`, `e2e-replace-trigger.sh`,
  `e2e-replace-identity.sh`, `e2e-retain-forget.sh` (all `terraform_data`,
  local state, no provider).
- **Asserts on:** planned actions per resource (create, update, replace,
  forget), apply order, an empty re-plan, values read across stacks.
- **Run:** `./plan.sh out/b b [terraform|tofu]`; `./e2e-retain-forget.sh`.
- **Needs:** both tools through mise; `plan.sh` needs AWS credentials in the
  environment (`AWS_REGION` defaults to `us-east-1`). The stand-ins need no
  AWS.
- **CI:** no. Outputs are recorded under `bridge/evidence/` by hand.

## 6. Emulator

- **Definition:** apply, re-plan, update and destroy against a fresh local AWS
  emulator with the real providers: `node emulator/run.js --tool both all`
  (named tests and corpus apps), and the CLI path `engine/e2e/run.sh` and
  `engine/e2e/assets.sh` (CDK CLI fork plus the engine).
- **Asserts on:** deployed state through the service APIs (never Cloud
  Control), the honesty guard (no emulated-but-empty type in state unless
  declared fake), an empty re-plan, nothing left after destroy; the runner
  exits non-zero only on new failures or on known gaps that now pass
  (`emulator/known-gaps.json`).
- **Run:** `emulator/setup.sh` once, then `node emulator/run.js --tool both
  --jobs 4 all` (or a test name); `node emulator/report.js`.
- **Needs:** Docker, the pinned emulator image (`emulator/emulator-image.env`;
  app A needs the opt-in `cdktn` image), the providers, the forks; the CLI path
  needs the CLI fork. Minutes per test.
- **CI:** no.

## 7. Live

- **Definition:** a deploy to a real AWS account: the Aurora DSQL run
  (`bridge/evidence/dsql/live.txt`), the CDK Pipelines run
  (`docs/pipelines-live-run.md`), the Docker image asset on AWS
  (`docs/results-history-3.md`).
- **Asserts on:** what AWS actually did: created objects, the pipeline run,
  destroy leaving nothing (or only what a retain policy keeps).
- **Run:** by hand, with credentials, per the doc that records the run.
- **Needs:** an AWS account and credentials; costs money and time.
- **CI:** no. Each run is a dated record, not a repeatable test.

## What a green run proves

- `node --test` prints `# tests N`, `# pass N`, `# skipped N`. Check the counts:
  a suite that a gate skips still exits 0.
- CI's bridge job runs on stock aws-cdk-lib without `@cdktn/awscc`, so it never
  exercises a synth through the bridge.
- A green probe proves that the meaning of what the case returns did not change,
  not that it is right: a golden can record a defect. What a case does not
  return is not compared, except resource addresses, variables and outputs.
- A message with no entry in `bridge/test/semantic/messages.ts` is compared as
  text.
- Emulator semantics are not AWS's: declared fakes are hollow, and fallback
  types read back their stored declaration (`emulator/README.md`).
