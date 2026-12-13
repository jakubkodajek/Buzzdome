---
name: bug-hunt
description: Adversarial bug hunt on a Buzzdome module, feature or the whole app - the bug-hunter tries to break it with inputs that reproduce, the verifier confirms, the test-engineer turns each confirmed bug into a failing regression test. Use when the user asks to find bugs, stress-test or harden code, or before a release.
argument-hint: "[path, feature or area]"
---

# Bug hunt

Target: $ARGUMENTS

1. Slug `bughunt-<area>`; create `.work/<slug>/`.
2. Delegate to **bug-hunter** with the slug and the target (paths, and
   what the area must guarantee). A wide target is split by area (game
   core, files, drivers, shell) into bug-hunters launched in one message,
   each with its own `findings-bugs-<area>.md`. Ask for the soak
   (`make soak`) and crash drills only when the game core or the journal is
   in scope.
3. Findings: delegate to **verifier**. None: report what was tried and stop.
4. For each CONFIRMED bug delegate to **test-engineer** for a failing
   regression test (one delegation for all of them).
5. Report the confirmed bugs by severity, each with its reproduction
   command and its regression test, and the attacks that found nothing.
   Ask whether to fix them now (then: `/feature`, step 5).
