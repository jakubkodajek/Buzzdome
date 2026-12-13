# CLAUDE.md

@AGENTS.md

## Always-loaded project memory

@docs/memory/project-context.md
@docs/memory/lessons-learned.md

## Claude Code specifics

- Start of a session: read the last entries of `docs/memory/progress.md`.
- Size the work first (`docs/agent-workflow.md`): a small fix is done
  directly and reviewed with `/review`; `/feature` is for a real feature.
  Other workflow skills: `/bug-hunt`, `/ux-audit`, `/adr`, `/handoff`. The
  `buzzdome-*` skills are the checklists for each layer.
- Subagents (`.claude/agents/`) start without this conversation: when you
  delegate, pass the task slug, the files involved, the acceptance
  criteria or the plan's path, and the `buzzdome-*` skill that applies.
  Launch independent subagents in one message so they run in parallel.
- Hooks (`.claude/settings.json`, `.claude/hooks/`) are a speed bump
  against dangerous shell commands, pushing a tag, and edits to secrets,
  lockfiles, generated bindings and local third-party material. If one
  blocks you, do not work around it: rephrase if it misread a harmless
  command (and add the case to `.claude/hooks/test_hooks.py`), otherwise
  ask Jakub.
- After editing anything in `.claude/` or `.mcp.json`: `make agents`.
