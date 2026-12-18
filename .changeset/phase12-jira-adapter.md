---
'@aiqa/integrations': minor
---

Jira Cloud adapter (Phase 12, Sprint I1): `JiraTracker` reads a story and its acceptance criteria,
files a bug with its evidence attached and linked to its story, comments and reads an issue's state,
through REST API v3. `adfToText` and `textToAdf` turn Atlassian Document Format into plain text and
back. Writes stay dry runs unless sent, and the tests run against recordings made from Atlassian's
published examples.
