# CLAUDE.md

@AGENTS.md

## Always-loaded project memory

@docs/memory/project-context.md
@docs/memory/lessons-learned.md

## Claude Code specifics

- Subagents live in `.claude/agents/`, skills in `.claude/skills/`.
- Workflow skills: `/feature` for a feature end to end, `/review` for a
  branch or PR, `/bug-hunt` to break an area on purpose, `/ux-audit` for
  the windows in the browser preview, `/adr` for a decision, `/handoff` to
  end a session. The `buzzdome-*` skills are the checklists they call.
- Subagents start with an empty context: when you delegate, pass the task
  slug, the files involved, the acceptance criteria and which `buzzdome-*`
  skill applies.
- Hooks in `.claude/settings.json` are a speed bump against dangerous shell
  commands, pushing a tag, and edits to secrets, lockfiles, generated
  bindings and the reference manual copies. If one blocks you, do not work
  around it: rephrase if it misread a harmless command (and add the case to
  `.claude/hooks/test_hooks.py`), otherwise ask Jakub.
- Read the latest entries of `docs/memory/progress.md` at the start of a session
  to pick up where the previous one stopped.
