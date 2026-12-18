---
'@aiqa/integrations': minor
---

Azure Boards adapter (Phase 12, Sprint I1): `AzureBoardsTracker` reads a user story and its acceptance
criteria, files a Bug work item linked to its story with its evidence uploaded and attached, comments
and reads a work item's state, through the work item tracking REST API 7.1. `htmlToText` and
`textToHtml` turn the HTML Azure Boards keeps into plain text and back, escaping everything written.
The criteria and bug-text helpers both adapters use move to `criteria.ts`.
