# Test-pruning campaign

Campaign mode prunes one subsystem's whole test surface: one package such as
`engine/` or `emulator/`, or one owner area of the bridge such as nested
stacks across its unit tests, probes, validate scripts and emulator tests. The
tiers, value bar, retention bar, candidate evidence, and validation in
[SKILL.md](SKILL.md) apply to every lane. This file adds the order of work.
Each step ends on its completion criterion; do not start the next step early.

A campaign plans the whole subsystem once and lands it as a series of PRs, one
lane each, so that every PR stays reviewable in under 30 minutes. Keep the
ledger and plans in the campaign's working notes or the tracking issue, not in
the repository.

## 1. Baseline

Record the subsystem's test, golden, fixture, and support line counts and
every test file's and probe set's result at a pinned `main` SHA. Run after
`pnpm build` with the forks installed, so that `bridge/test/forks` and the
probes run. Record the tools and versions used (terraform, OpenTofu, emulator
image). For the tiers CI does not run, the baseline is a local run; say so.

Keep three lists apart from the passes: baseline failures, tests that skipped
(statically, by a fork or tool gate, or by platform), and goldens that record
a crash or the opposite of their stated contract. A baseline failure is a bug
report until proven stale.

Done when every in-scope test file and probe set has a recorded result that is
a pass, a failure, or a named skip.

## 2. Lanes and inventory

Split the surface into **lanes** along production owner boundaries, not file
prefixes. In `bridge/src` those are areas such as materialization and
`hydrateFromCfn`, intrinsics and escaping, conditions and mappings, nested
stacks, cross-stack, assets, update and creation policies, signals, removal
policy, pipelines, the synthesizer and its options, and interop
(`reportFor`, `resourceFor`). Include the subsystem's cases in the other
tiers: the probes, validate and stand-in scripts, emulator tests, and engine
end-to-end runs that exercise the same owner, on both tools.

Done when every test file, probe case, golden file, and fixture the subsystem
owns belongs to exactly one lane.

## 3. Read-only ledger per lane

Give each lane to its own read-only agent. The agent reads every assigned test
in full, including probe cases and the golden lines they write. It also reads
the production owners and their entry points, callers, history, and CI
routing. Each test declaration or probe case goes into a written **ledger**
with one mark. A table-driven test is one declaration unless its rows need
different marks; then mark each row.

- `R`: retain, naming the contract and the bug it catches; a retained test that
  only moves to a better-named file stays `R` with the move noted;
- `F`: retain the contract but repair the assertion, such as an assert that
  never runs, an un-awaited rejection, a golden cut mid-message, or a golden
  pinning incidental text instead of the property the case is named for;
- `C`: consolidate, naming the owner that absorbs the assertion first: a sibling
  case, a stronger boundary suite, or a lower tier;
- `D`: delete, naming the proof that remains, or why no contract exists.

Judge a test by its assertions, not its name. Mark a skipped test `F` or `D`,
never `R`.

Done when every declaration in the lane has a mark and an evidence line.

## 4. Layer plan per lane

Treat the per-test ledger as input, not as the edit list. A second read-only
pass, starting from the ledger, looks for the redundant **layer**: a contract
proven again in a second tier, or in a whole-output golden around a targeted
assertion. Name the **keeper** suite for each contract. Prefer the real
boundary (a synthesized stack, a recorded real plan, a service API read in the
emulator) over a mocked collaborator, and the cheapest tier that can still
observe the failure. Correct any ledger errors this pass finds.

Done when each lane plan names its retired files, its keeper per contract, the
assertions to carry into keepers, the goldens and fixtures retired, and the
test-only production seams unlocked.

## 5. Cutover

Edit lane by lane, one PR per lane. Serialize changes to shared harnesses and
support files (`bridge/run-probes.sh`, `bridge/providers.sh`,
`emulator/run.js` and `emulator/lib/`, `coverage/harness.js`) through one
owner. With each lane, remove the test-only production seams it unlocks:
exports, options, environment variables, and injection parameters.

Keep routing true to the files:

- CI runs `engine/test/*.test.js`, `emulator/test/*.test.js` and
  `bridge/test/*.test.ts` on stock packages, not `test/forks`
  (`.github/workflows/ci.yml`); moving a test between those globs moves it in
  or out of CI;
- a probe set is a line in `bridge/run-probes.sh` plus its golden in
  `bridge/evidence/probes/`; adding, renaming or deleting one changes both;
- an emulator test is an entry in `emulator/tests/index.js`; a corpus app is
  in `emulator/corpus/selection*.json`, and its known gap in
  `emulator/known-gaps.json`.

Remove obsolete golden lines and orphaned fixtures with the tests that used
them. Put durable test-ownership rules where contributors read them
(`bridge/README.md`, `emulator/README.md`, `docs/cli-examples.md`), drawn from
mistakes this campaign actually found.

Done when every lane plan is applied and each lane's keepers pass.

## 6. Preservation review

Before claiming a lane complete, have an independent reviewer compare its
deleted coverage against the keepers. They look for contracts that lost their
only proof, including a matrix cell: terraform or OpenTofu, stock or forks.
They also look for new assertions that cannot fail.

For each restored contract, make one deliberate **mutation** of the production
owner and confirm the keeper goes red. Then restore the source byte for byte.
Run `pnpm build` before rerunning any probe or harness that loads `lib/`.

Done when every reported gap is restored or rejected with source evidence, and
every restored contract has a caught mutation.

## 7. Product defects

A baseline failure that survives into a keeper is a bug report. Fix it at its
owner as a separate `fix(<scope>):` PR, and prove it through the real user
flow, with a **control** run that reverts the fix and shows the old behavior.
Record unrelated product discrepancies, goldens that contradict their stated
contract, and contracts found with no test owner at all, as follow-ups
instead of fixing them in the campaign.

Done when each repaired defect has a failing control and a passing candidate
on the same harness.

## 8. Reconcile and hand off

Campaigns outlive many `main` commits. Before each lane PR, refresh from
`main`. When `main` modified a file the campaign deleted, re-evaluate the
incoming change first: port every new contract and regression it added into
the keeper. Only then keep the deletion. Rerun the subsystem's unit tests and
`run-probes.sh`, and the tool and emulator tiers the lane touches, on the
refreshed head; CI does not run them.

Hand off with the [SKILL.md](SKILL.md) report, plus:

- baseline and final test, golden, fixture, and support line counts, with
  production counted separately;
- lanes, retired layers, and keepers;
- skipped tests enabled or deleted;
- preservation gaps found and their mutations;
- product defects with control and candidate proof.
