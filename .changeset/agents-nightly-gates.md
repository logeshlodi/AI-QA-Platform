---
'@aiqa/ai-agents': patch
---

The requirement agent puts back a condition id (AC2) the model left out of a question instead of
throwing away the model's wording, and tells the model next to each gap which id and quoted words to
keep. The generator drops a named import its spec never uses before linting it. Both were the only
reasons the requirement and generator gates failed every agents nightly since December 13.
