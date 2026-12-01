---
description: Scaffold the automation for a story (page objects, fixtures, data, spec stubs) without full tests
agent: agent
argument-hint: The user story and the site or service it is for
tools:
  - read
  - search
  - edit
  - execute
  - todo
---
<!-- Generated from ai-kit/prompts/story-to-automation-skeleton.prompt.md by pnpm ai-kit:sync. Edit the source, not this file. -->

Create the skeleton the story's tests will need, so a person can fill in the cases.

1. List the pages, components and API operations the story touches. For each, check whether a page
   object, component or client already exists (`find-similar-test`).
2. Create what is missing: page objects with described locators and intent-named actions, a fixture
   entry, a data builder (`test-data-design`), and a spec file whose tests are `test.fixme()` with a
   title per acceptance criterion and a comment listing the steps.
3. Run `pnpm typecheck` and `pnpm lint` on the new files; fix what they report.

Report the files created and the TODOs left for the person.
