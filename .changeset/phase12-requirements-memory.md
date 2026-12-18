---
'@aiqa/cli': minor
'@aiqa/integrations': minor
---

Jira requirements memory (Phase 12, Sprint I2): `aiqa jira pull --sprint <id> | --epic <key>` writes
each story to `memories/requirements/<key>.json` (git-ignored) with its acceptance criteria parsed by
the A0 story parser; `aiqa jira clear` empties it. `aiqa jira check --staged`, run by the pre-commit
hook once `aiqa jira hook install` turns it on for a clone, prints which criteria the staged change
touches and which have no test, with rules only, and never blocks a commit. `JiraTracker.searchKeys`
reads the keys a JQL query matches.
