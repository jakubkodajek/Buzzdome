---
name: review
description: Review the current branch, a diff range or a PR with fresh-context subagents - reviewers find issues in parallel, an independent verifier rejects false positives, and the result is ranked. Scales with the diff, from one reviewer for a small fix to the full set for a feature. Use when asked to review code, a diff, a branch or a PR, and before any PR or merge.
argument-hint: "[PR number | branch | diff range] (default: current branch against origin/main)"
---

# Find, verify, rank

Target: $ARGUMENTS (if empty: `git diff --merge-base origin/main`).

You orchestrate; the subagents read. What to flag, severities and the
finding format: `docs/review-guide.md`.

1. **Scope.** Get the diff (`gh pr diff <n>` for a PR) and its
   `--stat`. Slug `review-<branch>`, or the feature's slug when called from
   `/feature`; create `.work/<slug>/`. Pick the reviewers from what changed:

   | The diff touches | Reviewers |
   | --- | --- |
   | only docs, comments or agent files | none: read it yourself and report |
   | any code | `code-reviewer` |
   | `crates/quiz-core`, the journal or show thread (`session.rs`, `show_thread.rs`, `pump.rs`), `crates/quiz-file`, `crates/buzzers`, `crates/lights` | + `bug-hunter` |
   | files and ZIPs, child processes, Tauri commands or capabilities, `crates/quiz-ai`, updates, downloads, `.github/`, dependencies | + `security-reviewer` |
   | what a window shows or how it is operated (`app/src` components, CSS, `i18n.ts`) | + `ux-ui-reviewer` |

2. **Find.** Launch the chosen reviewers in one message so they run in
   parallel. Give each: the slug, the exact diff range, the list of changed
   files, and the acceptance criteria or the plan's path if there are any.
3. **Verify.** No findings: skip to step 4. Otherwise launch `verifier`
   with the slug. It writes `.work/<slug>/verified-findings.md`.
4. **Report.** CONFIRMED, then PLAUSIBLE findings, most severe first, each
   with `file:line`, the failure scenario and the suggested fix; then how
   many were REJECTED, and which reviewers ran. Do not fix anything unless
   the user asked for fixes (then: the fix loop of `/feature`, step 5).
5. **PR comments**, only if the user asked: post each CONFIRMED finding as
   an inline comment with `gh`, one per finding. Never approve or merge.
