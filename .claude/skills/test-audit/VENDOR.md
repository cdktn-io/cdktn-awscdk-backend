# Vendored from openclaw

This skill is adapted from the `test-audit` skill in
[openclaw/openclaw](https://github.com/openclaw/openclaw) (MIT).

- Origin:
  <https://github.com/openclaw/openclaw/blob/eb1b48c58b61dec3cc273587d44e4f9a7eaa29f9/.agents/skills/test-audit/SKILL.md>
- Commit: `eb1b48c58b61dec3cc273587d44e4f9a7eaa29f9`
- Files taken: `SKILL.md`, `CAMPAIGN.md`
- License: [LICENSE](LICENSE) is OpenClaw's MIT copyright and permission
  notice, copied from that commit. It covers the portions of this directory
  taken from OpenClaw.

Adapted to this repository: its test tiers and CI routing, snapshot
rules, contracts worth retaining, and validation commands replace the
openclaw-specific ones.

This copy comes from cdk-terrain's adaptation
([open-constructs/cdk-terrain](https://github.com/open-constructs/cdk-terrain)
`.claude/skills/test-audit` at `49600c16e`) and was adapted here: the seven
bridge tiers (static, unit, synth-contract, tool-validate, plan, emulator,
live), probe goldens, and refactor-proof assertions replace the cdk-terrain
ones.
