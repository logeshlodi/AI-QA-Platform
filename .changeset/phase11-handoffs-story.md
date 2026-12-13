---
'@aiqa/ai-agents': minor
---

Hand-off contracts and a story parser (Phase 11, Sprint A0). `HANDOFF_CONTRACTS` holds a zod schema for what each agent passes to the next, from a story to a release note, and `checkHandoff` checks one. `parseStory` reads a user story as Gherkin, Markdown or plain text and returns its testable conditions (Given/When/Then, should and must rules, limits with their boundary values), its gaps and one question per gap. It uses rules only; no model is asked.
