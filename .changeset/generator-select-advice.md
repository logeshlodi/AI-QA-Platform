---
'@aiqa/ai-agents': patch
'@aiqa/cli': patch
---

The generator's check explains `toHaveText` on a dropdown: the text of a `<select>` is every option, so
the model is told to use `toHaveValue`.
