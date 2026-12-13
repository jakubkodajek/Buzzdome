# ADR-0001: Multi-agent workflow, with AGENTS.md as the canonical instructions

- **Status:** Proposed
- **Date:** 2026-11-07
- **Deciders:** Jakub

## Context
Buzzdome is built mostly by AI coding agents. The instructions lived in
`CLAUDE.md`, with `AGENTS.md` pointing to it, an architecture page in
`.claude/ARCHITECTURE.md`, and task checklists in `.claude/skills/buzzdome-*`.
There was no shared way for agents to plan, test first, review each other
and keep memory between sessions, and nothing deterministic stopped an agent
from editing generated bindings or pushing a release tag.

## Options considered
1. **Keep the current files** - no churn; but no review loop, no memory, and
   other tools (Codex, Copilot) only get a pointer.
2. **Adopt `dev_template`'s workflow, tailored** - one canonical `AGENTS.md`,
   subagents with separate duties, find-verify-rank reviews, hooks, project
   memory in `docs/memory/`; costs more tokens per feature.

## Decision
Option 2. `AGENTS.md` holds the shared instructions (moved from `CLAUDE.md`
unchanged in substance); `CLAUDE.md` imports it with the always-loaded memory.
Agents and skills are authored in `.claude/` and generated for Codex and
Copilot by `scripts/sync_agents.py`. The architecture page moves to
`docs/architecture.md`. The `buzzdome-*` skills stay the checklists that the
workflow agents follow.

## Consequences
- Positive: reviews by a fresh context with false-positive filtering;
  hooks are a speed bump against edits to bindings, lockfiles and manual
  copies and against pushing tags (CI, `.gitignore` and the `release`
  approval stay the real guards);
  memory survives sessions; one source for every tool.
- Negative: multi-agent runs cost many more tokens (Anthropic measured about
  15x for its research system), so `/feature` is for real features and small
  fixes use `/review` once. Generated copies must be re-synced (CI checks).
- Follow-ups: Jakub sets this ADR to Accepted or rejects it; optional Claude
  review on PRs needs the `ENABLE_CLAUDE_REVIEW` variable and an API key.

## Update 2026-12-13
The generated Codex and Copilot copies (`.codex/`, `.agents/`,
`.github/agents/`, `.github/copilot-instructions.md`) and
`scripts/sync_agents.py` were removed, as only Claude Code is used, and so
were the optional Claude review and `@claude` workflows, which were never
turned on.
`AGENTS.md` stays the shared instructions file for any tool.

## Update 2026-12-13 (second)
The setup was tightened after a month of use; the decision stands.
- Process scales with the task: `/feature` starts by sizing it, `/review`
  picks reviewers from the diff and skips the verifier when nothing was
  found, and the fix loop re-reviews only the fix.
- Models: `opus` for the planner, implementer, code and security
  reviewers, bug-hunter and verifier; `sonnet` for the test-engineer and
  the UX reviewer; `haiku` for the docs-keeper, whose job is now
  bookkeeping only. The values the `model` field accepts were checked in
  the subagent docs on this date.
- The read-only agents can write their report, and a frontmatter hook
  (`protect_files.py --only`) refuses their writes outside `.work/`.
- One fact in one place: the finding format moved to
  `docs/review-guide.md`, the module list to `docs/architecture.md`, the UI
  conventions to the path-scoped `.claude/rules/frontend.md`, which brings
  `AGENTS.md` under the 200 lines the memory docs recommend.

## Sources
Read on 2026-12-13:
- Claude Code, subagents (frontmatter fields, models, tools, hooks, what
  loads at startup): https://code.claude.com/docs/en/sub-agents
- Claude Code, skills (frontmatter fields): https://code.claude.com/docs/en/skills
- Claude Code, model aliases: https://code.claude.com/docs/en/model-config
- Claude Code, memory and imports (file size, path-scoped rules):
  https://code.claude.com/docs/en/memory
- Claude Code, hooks (exit code 2, hooks inside subagents):
  https://code.claude.com/docs/en/hooks
- Claude Code, best practices (review in a fresh subagent):
  https://code.claude.com/docs/en/best-practices
- Anthropic, multi-agent research system (token cost):
  https://www.anthropic.com/engineering/multi-agent-research-system
- Anthropic, building effective agents (evaluator-optimizer):
  https://www.anthropic.com/engineering/building-effective-agents

Cited by the original decision, not re-read:
- OpenAI Codex, AGENTS.md: https://developers.openai.com/codex/guides/agents-md
