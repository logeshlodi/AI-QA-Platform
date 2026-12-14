---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

Requirement agent (Phase 11, Sprint A2): `aiqa agents requirement --story <file>` reads a story's
testable conditions and gaps with the story parser, finds the docs and specs that cover each condition
when the knowledge index is on, and asks a model only to word the gaps' questions. Its questions are
kept only when each names its condition, keeps the quoted words and adds no number the story lacks;
otherwise the parser's questions are used. It has an output contract, a labelled eval over five
stories and a judge rubric.
