---
name: test-audit
description: "Invoke whenever writing, changing, reviewing, or sweeping tests. Authoring gate for new tests plus audit workflow for low-value, implementation-coupled, or duplicative tests and the test-only production seams they demand."
---

# Test Audit

Three modes, one value bar. Authoring mode gates every new or changed test at
write time. Audit mode runs focused sweeps of tests that re-assert source,
duplicate stronger proof, couple behavior to implementation, or keep test-only
production seams alive. Continue broad audits as separate coherent follow-up
PRs; optimize for confidence, not deletion count. Campaign mode prunes one
whole subsystem's test surface (one package such as `engine/`, or one owner
area of the probes); before starting one, read [CAMPAIGN.md](CAMPAIGN.md).

## Test tiers

Every contract has one primary owning tier. Know the tiers before judging a
test; [TIERS.md](TIERS.md) has, for each, what it asserts on, how to run it,
what it needs, and whether CI runs it. From cheapest to costliest: static
(`tsc`, pack), unit (`node --test` per package), synth-contract (a CDK app in,
`cdk.tf.json`, manifests, report or synth error out: probes, showcase,
coverage), tool-validate (`terraform`/`tofu validate`, `console`), plan
(planned actions), emulator (apply, update, destroy on a local AWS emulator),
live (a recorded deploy to AWS). CI runs only unit and the engine's static
gates.

## Authoring gate

Before adding any test, answer five questions; a missing answer means do not
add it yet:

1. What observable behavior, invariant, or independent contract does it protect?
2. What credible regression makes it fail?
3. Which [tier](#test-tiers) owns it? Use the cheapest tier that can observe
   the failure. A mapping decision of the bridge belongs in synth-contract; a
   tool tier needs a risk only terraform, OpenTofu, a provider schema, or a
   service API can show.
4. Why does existing coverage not already catch that failure? Each contract has
   one primary test owner at the strongest boundary; another tier or tool
   needs its own distinct risk. Prefer extending a probe set or a table-driven
   case over a near-duplicate test; consolidate duplicated setup in the same
   change.
5. Does it need a production seam (export, option, environment variable,
   injection parameter) that no production caller needs? If yes, move the test
   to the real boundary instead.

Then check the test against every [junk pattern](#junk-patterns); a match fails
the gate unless the [retention bar](#retention-bar) names the contract it
independently guards. A test that would break under behavior-preserving
refactoring is asserting implementation, not behavior; rewrite it at the
owning boundary before landing it (see
[Refactor-proof assertions](#refactor-proof-assertions)).

Bug regression tests must fail on the pre-fix code for the intended reason and
pass after the owner-boundary repair. A regression test that never demonstrably
failed proves the mock, not the fix. One regression at the owner boundary
covers the bug; do not replay the same scenario at every tier or on every tool
it crosses.

A backend or synthesizer option (`retainPolicy`, `awsccVersion`,
`cfncompatVersion`, `customResourceResponseBucket`, ...) needs a case for its
default and one for each non-default value it supports. A test added only to
look thorough fails the gate.

## Goldens and recorded evidence

Much of this repo's proof is a recorded value: a probe golden in
`bridge/evidence/probes/`, a validate log in `bridge/evidence/`, a coverage
summary in `coverage/results*/`. (The plans in `engine/test/fixtures/` are
real tool output, an independent source.) A golden produced by the code under
test is a contract only on these terms:

- The case isolates one shape and its entry is small enough to review. The
  probes compare it by meaning (`bridge/test/semantic/compare.ts` says what
  counts as equal), so it holds the contract, not the wording.
- A case named for a property (a forget floor, a refused key, an escaped
  string) prints that property, not the whole resource or the whole error.
- Accept only the cases you meant to change: `PROBE_UPDATE=<set>/<case>` for
  meaning, `PROBE_UPDATE_ADDRESSES=<set>/<case>` for addresses. Review every
  changed line against the source change. A changed address destroys and
  recreates a user's resource: it needs a reason, not only a new golden.
- A recorded file that no script compares is a note, not a test.

## Junk patterns

The shared checklist for both modes: the authoring gate rejects a new test that
matches one, and audits hunt for existing tests that do.

- assertion-free coverage probes, and "does not throw" as the only assertion
  where an output or error text is observable;
- assertions that cannot run or cannot fail: an `assert` inside a loop over an
  empty match, an un-awaited `assert.rejects`, a truthiness check on a
  function reference, a negative match on a string the code never emits,
  an inequality between values that differ by construction;
- self-comparisons and identity copiers; copied fixtures, inventories,
  manifests, or export lists; exact source, import, or string greps;
- private predicate or call-shape tests duplicated at real boundaries, such as
  a mocked internal when a synthesized stack would prove the outcome;
- duplicate invocations of the same contract, including two probe cases with
  the same input under two names;
- per-tier replays of a contract one owner already proves: a property pinned
  by a probe and again by a validate log and an emulator check, where the
  later tiers add no tool or service risk;
- tests whose only purpose is preserving test-only exports, options,
  environment variables, or injection parameters; helpers defined in the test
  file and tested there; production code whose only callers are tests;
- expected values produced by the code under test, outside the
  [golden terms](#goldens-and-recorded-evidence). Where the exact value is the
  contract, pin a known answer from an independent source (CloudFormation's
  documented semantics, a real tool run);
- mocks that implement the asserted behavior, or one identical mock standing in
  for different APIs;
- runner-output checks that pass when no test ran, such as matching only `ok`, or a script that exits 0 whatever the tool said;
- negative controls that pass for an unrelated reason, such as a rejection from
  a different guard or one the production path never reaches;
- names or comments that promise more than the case exercises, or the
  opposite: a comment saying the synth must fail over a golden recording OK;
- a golden line cut mid-message (`.slice(0, N)` on an error), so it pins
  whatever wording happens to fall before the cut;
- a golden that records a harness crash (`Cannot convert undefined or null to
  object`, `Cannot read properties of undefined`) instead of the behavior the
  case is named for;
- printed results that no script compares: a `validate exit` line, a
  `compare.js` report or an evidence file read only by a human;
- standing `test.skip`, `test.todo`, and gated suites that never run in any
  tier anyone runs: repair and enable them, or delete them.

## Refactor-proof assertions

The bridge and engine are refactored against contracts, so assert at a
contract: a CDK app in, and out a property of the Terraform configuration, a
plan action, a report category, or deployed state. Do not assert on:

- phase order or the subcommand sequence (`version, init, plan, show, apply`)
  unless the order is itself observable to the user;
- private function or module names, or calls into them;
- hash-suffixed ids the bridge chose: nested-stack prefixes
  (`ParentChild8B49BB45_`), names of decomposed or added resources. The
  CloudFormation logical id aws-cdk assigns staying the Terraform name is a
  contract; look it up from the stack rather than retyping the hash;
- JSON key order of objects built by iteration;
- loss, warning or error wording. Assert the category, the construct path and
  the resource or property named.

In a probe golden, the contract is: OK or ERROR, the construct path and the
property or key named in an error, which resource types and names exist, the
attribute values the case is about, and the `lifecycle` or forget floor
emitted. The harness (`bridge/test/semantic/`) ignores the incidental part:
message prose, spelling of an HCL expression, key order, set order, names the
bridge minted when they change everywhere. It compares addresses in a check of
their own. State the outcome a case is written for (`expect: 'OK' | 'ERROR'`,
or a predicate as in `probes-round3.ts`), and return only what it is about.

## Value bar

Tests justify their maintenance cost by protecting behavior, a credible
regression, or an independently meaningful contract. In an audit, an existing
test that must change for behavior-preserving source reorganization is suspect,
not automatically deletable; the authoring gate still rejects new ones.

Before judging a candidate, read the complete test and production owner, its
entry point, callers, callees, sibling implementations, overlapping tests in
other tiers, CI routing, and relevant history. Read `README.md`,
`bridge/README.md`, `docs/cli.md`, `emulator/README.md`,
`docs/known-limits.md` and `.github/workflows/ci.yml` first. When the test
claims behavior of CloudFormation, aws-cdk, terraform, OpenTofu, awscc or
cfncompat, inspect that dependency's source, schema, or real output directly.

## Discovery

Keep discovery read-only and report evidence before editing. For broad scope,
run parallel discovery lanes when available: bridge unit (`bridge/test`, `test/forks`); probes and showcase
(`bridge/probes*.ts`, `evidence/probes/`, `apps/`, `run*.ts`, `compare*.js`);
tool tiers (`bridge/validate*.sh`, `eval-*`, `plan*`, `e2e-*` and their
`bridge/evidence/` records); engine (`engine/test`, `engine/e2e`,
`docs/cli.md`); emulator (`emulator/test`, `tests`, `lib`) and the coverage
harness; a cross-cutting sweep, including probe-versus-tool-tier overlap.

Outside campaign mode, prefer a few high-confidence candidates over a large
speculative inventory. Hunt for the [junk patterns](#junk-patterns).

## Retention bar

Keep a test when it independently enforces a synthesized `cdk.tf.json` or
manifest shape (`cdk:deployable` fields, the asset manifest); the CloudFormation
logical id staying the Terraform name; a loud refusal with the construct path;
a report category (mappings, losses, warnings); a backend or synthesizer
option's behavior; a provider or tool version floor; the engine's reading of
plans, its exit codes, or its workspace and lock handling; the emulator guard;
a name preserved for cdktf compatibility (`cdk.tf.json`, `cdktf.json`,
`CDKTF_*`, `//` metadata); or a user-facing error text a doc quotes.

Judgement calls: the same case on terraform and on OpenTofu is matrix
coverage, not duplication (forget, `-suppress-forget-errors`, version floors
differ). `bridge/test` runs on stock packages in CI; a case that needs the
forks belongs in `test/forks` or a probe. An emulator check is the contract
for service effects of real types, not of declared fakes or fallback types.

Also keep call ordering when order is observable behavior; regressions with a
credible failure mode; failure and transient-error paths a higher tier cannot
reproduce; source inspection when it is the cheapest independent guard (it
fails when the contract changes and survives an identifier-only refactor).

A retained test that fails on the baseline is a possible product bug:
reproduce it and repair the owner rather than deleting it. A golden that
records the opposite of its stated contract is an open product decision:
report it, do not flip it.

Static or slow is not a deletion reason. A test that resembles implementation
may still be the independent contract; prove otherwise before removing it.

## Candidate evidence

Record every field below before editing. A missing field means the candidate is
not ready for deletion:

the exact test or probe case and location; its tier and matrix cells
(terraform or tofu, stock or forks, emulator image); the failure it can
actually detect; non-test callers of the covered seam, from `git grep` (no tool
reports unused exports here); the stronger remaining owner-boundary proof, or
why none is needed; the history and reason the test or seam exists; the
production, golden, fixture, or support deletion unlocked; the risk and the
focused validation command.

## Edit shape

Choose one coherent owner-boundary batch, reviewable in under 30 minutes, kept
apart from feature and fix PRs. Delete obsolete test-only exports, options, wrappers, and dead production
paths instead of preserving aliases. Removing a public export of
`@cdktn/awscdk-backend` or a member of `engine/lib/contract.d.ts` is an API
change, not audit cleanup; report it as a follow-up. Move retained regressions
to their canonical owners. Delete the golden lines and fixtures a removed case
leaves behind.

Prefer net-negative production LOC; do not add replacement tests that restate
the implementation, or turn uncertain candidates into cleanup.

## Validation

Commands for every step are in [TIERS.md](TIERS.md).

1. `pnpm build`, then run the smallest owner and sibling tests.
2. Confirm in the output that each suite ran rather than skipped (`# tests`,
   `# skipped`), and say which cells (tool, stock or forks)
   you ran. CI runs only the unit tier and the engine's static gates.
3. For a removed grep or call-shape assertion, run the real path that owns the
   contract: the synth, the validate, the plan or the emulator test.
4. A changed golden line is a behavior change. Explain every changed line by
   the source change before accepting it; all other probe cases stay green.
5. Run `pnpm typecheck` and `git diff --check`.
6. Name the CI jobs the change touches in `.github/workflows/ci.yml`.
7. Inspect `git diff --numstat`; report production and tooling separately from
   tests, goldens, and fixtures.
8. Review the final diff with `/code-review` when it is available.

## Landing and continuation

Commit, push, open a PR, or land only when authorized. Title a pure test change
`test(<scope>):`, and use `refactor(<scope>):` when production seams are
removed with it; the scope is the owning package (`bridge`, `engine`,
`emulator`, `coverage`), or `ci` for the workflow. Land one coherent PR at a
time; after landing, refresh from current `main` and rerun read-only discovery
for the next high-confidence batch.

## Handoff

Report the root cause and removed low-value categories; production owner
simplifications; retained false positives and why they remain valuable; the
proof actually run, by tier and tool, and what CI does not run; production
versus test, golden, and fixture LOC; PR and merge state; and named
follow-ups, including contracts found with no test owner.
