---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

Add the Release agent (Phase 11, Sprint A2): every gate's result in, a go or no-go note out, with why
the release cannot go and who closes each open gate. Go only when every gate passed; a model may word
the note but never change the decision. `aiqa agents release --gates <file>` prints it, and
`--strict` exits 1 on no-go.
