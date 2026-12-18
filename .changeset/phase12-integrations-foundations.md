---
'@aiqa/integrations': minor
'@aiqa/shared': minor
---

Phase 12, Sprint I0: the foundations every integration builds on. `@aiqa/integrations` (new,
private) holds one `TrackerAdapter` interface checked with zod (read a story, create a bug with
attachments, link it, comment, read an issue's state), a memory tracker as its reference, an HTTP
client that refuses any host the settings do not name and turns every write into a masked dry run
unless sent, and a replay server of recorded answers for offline tests. `@aiqa/shared`'s environment
schema gains the Jira, Azure Boards, Slack and Teams variables, all optional and off by default.
