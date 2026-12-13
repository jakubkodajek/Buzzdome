---
name: handoff
description: End-of-task or end-of-session handoff - leave the working tree clean and record progress, feature status and lessons in docs/memory/ so the next session, human or agent, can continue without this context. Use when the user says they are done, after finishing a task, and before context runs out.
---

# Session handoff

1. `git status`. Commit work that passes its checks; describe exactly what
   is unfinished and why for anything you leave uncommitted.
2. State of the checks: the last `make check` output of this session (or
   of the `buzzdome-verify` checks that applied). Run it now if code
   changed since. Docs-only work needs `make agents` at most.
3. Delegate to **docs-keeper** with: what was done (commits), the task
   slugs, the check result with its output, open questions and the next
   step. For a session that only changed a line or two, write the
   `docs/memory/progress.md` entry yourself instead.
4. A decision made this session that is hard to reverse: the `adr` skill.
5. Show the user the new progress entry, the changed memory files and any
   docs the docs-keeper found missing.
