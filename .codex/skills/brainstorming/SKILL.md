---
name: brainstorming
description: 'Explore a feature, story or change before planning: risks, edge cases, failure paths, users, data, environments and the questions nobody has asked yet.'
---

# Brainstorming test ideas and risks

Widen before you narrow: list what could matter, then let `writing-plans` choose.

## Steps

1. Restate the subject in one sentence and list its acceptance criteria.
2. Walk the heuristics in `references/heuristics.md` and write ideas under each: users and roles,
   inputs and boundaries, states and transitions, errors and recovery, time, concurrency, data
   volume, integration points, security, accessibility, performance, observability.
3. Mark the riskiest five (likelihood × impact) with `★`.
4. List open questions for the product owner.

Keep each idea to one line. Do not filter for feasibility yet.

## Files in this skill

- `skill-card.yaml`: inputs, outputs, quality rules and scenarios.
- `references/heuristics.md`
- `examples/`: worked examples.
