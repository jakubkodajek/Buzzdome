# Project memory

Durable, version-controlled memory shared by humans and every AI agent. Agents start
each session with an empty context; this folder is how knowledge survives between
sessions, tools and people.

| File | What goes in | Who writes | Loaded |
| --- | --- | --- | --- |
| `project-context.md` | Product goals, users, constraints, glossary | Jakub and agents when a fact changes, rarely | Every Claude session (imported by `CLAUDE.md`) |
| `lessons-learned.md` | Short imperative rules learned from mistakes | `docs-keeper`, humans | Every Claude session (imported) |
| `progress.md` | Append-only session log / handoff notes | `docs-keeper`, `handoff` skill | Read latest entries at session start |

## Rules

- Keep what loads every session short: `AGENTS.md` under 200 lines, the two
  imported memory files under 60 each. Longer files use more context and
  reduce adherence (Claude Code docs, "How Claude remembers your project":
  https://code.claude.com/docs/en/memory).
- Facts that only matter for part of the code belong in `.claude/rules/` with `paths:`
  frontmatter, procedures belong in skills.
- Never store secrets or personal data here.
- Nothing here copies a fact that has a home elsewhere: decisions are ADRs in
  `docs/adr/` and the spec, what is built is the feature matrix
  (`docs/features.csv`).
