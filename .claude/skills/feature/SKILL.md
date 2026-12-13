---
name: feature
description: Build one Buzzdome feature end to end with subagents - plan with acceptance criteria, failing tests first, implementation, review with independent verification, a bounded fix loop, handoff. Use when the user asks to build or change a feature that spans layers or touches game rules, the journal, the quiz format or hardware. Not for a small fix - step 0 says what to do instead.
argument-hint: "[feature description or spec ID]"
---

# Feature pipeline

Task: $ARGUMENTS

You are the **orchestrator**: you delegate, read the reports and decide.
Keep your own context small. Subagents start with nothing but their agent
file and the project instructions, so every delegation carries the slug,
the files involved, the acceptance criteria (or the plan's path) and the
`buzzdome-*` skill that applies.

## 0. Size the task
- **Small** (one layer, a few files, no invariant of `docs/architecture.md`
  touched, the behaviour is not in doubt): do not run this pipeline. Write
  the regression or unit test, make the change following the `buzzdome-*`
  skill, run the `buzzdome-verify` checks that apply, then `/review` (it
  picks one reviewer for a small diff).
- **Feature** (anything else): continue. Pick a kebab-case `<task-slug>`,
  create `.work/<task-slug>/`, note the spec ID (`docs/specification.md`)
  and the feature-matrix row (`docs/features.csv`) if it has them, and
  work on a branch: `git switch -c feat/<task-slug>` (a cloud session keeps
  the branch it was given).

## 1. Plan
Delegate to **planner**. Read the plan. Status `needs-decision`, or an open
question that changes the design or what the audience sees: ask the user
before going on. Otherwise go on without asking.

## 2. Tests first
Delegate to **test-engineer**. The report must show the new tests failing
for the right reason.

## 3. Implement
Delegate to **implementer**. The report must show the tests passing and the
output of `make check` (or of the `buzzdome-verify` checks that apply).
Independent parts of a plan (a Rust crate and a UI screen with an agreed
type between them) may go to two implementers at once only when their
files do not overlap.

## 4. Review
Run the `review` skill's steps 1 to 3 on the branch with this slug. Its
table picks the reviewers; the plan's review scope overrides it.

## 5. Fix loop (at most 3 rounds)
While `verified-findings.md` holds CONFIRMED critical or major findings:
1. **test-engineer** writes a failing regression test for each confirmed
   bug.
2. **implementer** fixes the CONFIRMED findings and shows the checks green.
3. Review the fix only: `code-reviewer` on the fix commits' range (plus the
   reviewer whose finding was fixed, when the fix is in its field), then
   `verifier` if there are new findings.
After round 3, stop and give the remaining findings to the user. Minor,
nit and PLAUSIBLE findings do not start a round: list them in the summary.

## 6. Finish
- Run `make check` yourself and show the output. Hardware-only criteria
  become a section in `docs/hardware-test.md` for Jakub (`buzzdome-hardware`).
- Run the `handoff` skill.
- Summarise: what was built, the evidence, the findings left, a PR title.
  Open the PR only if the user asked. Merging, the version and tags:
  `AGENTS.md`, Rules.
