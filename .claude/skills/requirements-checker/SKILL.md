---
name: requirements-checker
description: Compare a story's acceptance criteria with the code and tests, and report each criterion as implemented, tested, both or missing, as JSON for the Jira memory.
---

# Requirements checker (criteria vs code and tests)

Trace each acceptance criterion to the code that implements it and the test that proves it.

## Steps

1. Number the criteria. For each, pick the domain words to search for.
2. Find the implementation: search the service code and `memories/repo/domain/` (business rules,
   endpoints). Record file and line.
3. Find the test: search specs for the behaviour, then read the assertion. A test counts only if its
   assertion would fail when the criterion is broken.
4. Status: `both`, `implemented` (no test), `tested` (test but code not found — suspicious), `missing`,
   or `unknown` with a reason.
5. Write JSON matching `assets/REQUIREMENTS_SCHEMA.json`, then the summary table and gaps. The JSON
   can be stored with the story in the Jira memory (Phase 12).

## Files in this skill

- `skill-card.yaml`: inputs, outputs, quality rules and scenarios.
- `assets/REQUIREMENTS_SCHEMA.json`
- `examples/`: worked examples.
