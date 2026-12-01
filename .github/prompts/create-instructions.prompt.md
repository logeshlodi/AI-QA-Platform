---
description: Create a new path-scoped instructions file in ai-kit/ for a kind of file
agent: agent
argument-hint: The kind of file (e.g. "GraphQL clients") and its glob
tools:
  - read
  - search
  - edit
  - execute
---
<!-- Generated from ai-kit/prompts/create-instructions.prompt.md by pnpm ai-kit:sync. Edit the source, not this file. -->

Create `ai-kit/instructions/<name>.instructions.md` for the kind of file named below.

1. Read three to five existing files of that kind and the rules already in `ai-kit/instructions/`.
   Write only rules the code already follows or that review keeps asking for; cite an example file
   for each.
2. Use the front matter `applyTo` (the glob) and `description`, then `## Mandatory`, `## Forbidden`
   and `## Error-message template` sections, like the existing files.
3. Run `pnpm ai-kit:sync` and `pnpm ai-kit:check`.
