---
name: memory-synthesizer
description: Compress the domain records into a summary that fits a token budget (domain-summary.jsonl and .md), most important first, for assistants to load at the start of a task.
---

# Token-budgeted memory synthesizer

Assistants cannot read hundreds of records each time; give them the best page.

## Steps

1. Run `node scripts/ai-kit/knowledge/summary.mjs --budget 4000`.
2. It ranks records by kind (services, endpoints, topics, schemas, rules, state machines, config,
   glossary, the rest), writes one line per record until the budget is spent, and notes how many were
   left out.
3. Read the `.md` result; if an important record is missing, raise its kind's priority or the budget.
4. Assistants load `domain-summary.md` first and read full records by id when needed.
