---
description: Write or refresh the documentation of a package or service from its code
agent: agent
argument-hint: The package or app folder, e.g. apps/order-service
tools:
  - read
  - search
  - edit
  - execute
---
<!-- Generated from ai-kit/prompts/generate-app-docs.prompt.md by pnpm ai-kit:sync. Edit the source, not this file. -->

Document the package or service named below for a newcomer.

1. Run `pnpm knowledge:scan` and read the records for this service in `memories/repo/domain/`
   (endpoints, topics, schemas, config, statuses).
2. Read the entry point, the public exports and the tests to learn what it does and how it is used.
3. Update its `README.md`: what it is for, how to run it, configuration (from the config records),
   its interface (endpoints, topics, CLI), how it is tested, and links to the deeper docs.
4. Every claim must come from the code or a record; cite the file. Do not invent features.
5. Run `pnpm format:check` and the docs build if the page is in `apps/documentation`.
