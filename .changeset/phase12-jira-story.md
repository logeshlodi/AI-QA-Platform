---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
'@aiqa/integrations': minor
---

`aiqa agents jira-story` writes a bug report (from `aiqa agents bug`) or a coverage gap (the
conditions of a story that nothing in the repository checks) as a story with acceptance criteria in
Gherkin, which the story parser reads back. The rules write the whole story; a model, when on, only
words the title and the "As a, I want, so that" line, and its wording is checked. `--out` writes the
Markdown; `--file jira` files it as a Story through the I1 adapter and links it to the issue it came
from, a dry run unless `--send`. New in `@aiqa/integrations`: `JiraTracker.createStory` and
`storyDraftSchema`. New in `@aiqa/ai-agents`: `storyFromBug`, `storyFromGap`, `wordStory`,
`renderDraftStory` and the `storygen` prompt.
