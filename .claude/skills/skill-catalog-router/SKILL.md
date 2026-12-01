---
name: skill-catalog-router
description: Pick the right skill, prompt or agent for a request from the kit catalog, explain why, and name the order to run them in.
---

# Skill catalog router

Route a request to the kit's skills, prompts and agents.

## Steps

1. Read the catalog: the "Skills" list in `AGENTS.md` and each `skill-card.yaml` (triggers, notFor,
   workflow.before/after).
2. Match the request to triggers; rule out candidates whose `notFor` matches.
3. Order the chosen skills by their `workflow.before` / `after` links.
4. If an agent bundles the same skills (`.github/agents`, `.claude/agents`), suggest the agent.
5. Answer: the route, one line of why per step, and the first command or prompt to run.
