---
name: adr
description: Write an Architecture Decision Record in docs/adr/ for a significant or hard-to-reverse technical choice in Buzzdome (a file format, a dependency, a new process or thread, a protocol, a workflow) with context, options, decision and consequences. Use when such a decision is made or proposed.
argument-hint: "[decision title]"
---

# Architecture Decision Record

Decision: $ARGUMENTS

1. Next number: `ls docs/adr/ | sort | tail -1`.
2. Copy `docs/adr/template.md` to `docs/adr/NNNN-<kebab-title>.md`.
3. Fill in the context, at least two options with what each costs, the
   decision and its consequences. Cite a source (docs, a measurement) for
   each factual claim, and only sources you read.
4. Status starts as `Proposed`; only Jakub sets `Accepted`.
5. If the decision changes behaviour, update `docs/design.md` where the
   choice is described, and link the ADR there rather than repeating it.
