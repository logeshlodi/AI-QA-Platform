---
name: writing-plans
description: Turn brainstormed ideas and acceptance criteria into a prioritised, levelled test plan table that reuses existing tests and names the data each case needs.
---

# Writing a test plan

A plan says what to test, at which level, how urgently, and with what data.

## Steps

1. Number the acceptance criteria (AC1, AC2…).
2. For each idea worth keeping, write a case: ID, Given/When/Then, the ACs it covers.
3. Choose the level: unit for logic, API for rules and contracts, UI for what only the browser shows,
   plus contract, load, accessibility or visual where they fit. Prefer the lowest level that proves it.
4. Priority: P1 = release blocker, P2 = every change, P3 = nightly.
5. Search for existing tests; mark cases that extend one, with its path.
6. Check coverage: every AC has a P1 or P2 case. List gaps and open questions at the end.
