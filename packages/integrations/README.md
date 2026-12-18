# @aiqa/integrations

How the platform reaches the tools a team already uses: Jira and Azure Boards for stories and bugs,
Slack and Teams for messages (Phase 12, [integrations-plan.md](../../docs/integrations-plan.md)).
Sprint I0 is the foundation every adapter builds on; the adapters come in Sprints I1 to I3.

| Piece                                 | What it does                                                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TrackerAdapter`, `checkedTracker`    | One interface for every tracker: read a story, create a bug with attachments, link it to a story, comment, read an issue's state. Checked with zod.    |
| `MemoryTracker`                       | A tracker kept in memory: the reference the real adapters follow, and a stand-in for other packages' tests.                                            |
| `integrationSettings`, `allowedHosts` | Which integrations are on, from the environment (`.env.example`). Half a configuration is an error that names what is missing.                         |
| `IntegrationClient`                   | Every request: refused unless its host is configured, a dry run for any write unless sent, secrets masked when printed, every answer checked with zod. |
| `startReplay`, `loadRecordings`       | A local server that answers with recorded responses, so every adapter is tested in CI without an account.                                              |

## Rules

- **Off by default.** An integration is on only when all its variables are set.
- **Only configured hosts.** A request to any other host is refused before it is sent or printed.
  Only HTTPS leaves the machine; plain HTTP is for the replay server on localhost.
- **Dry run first.** Reads are sent; anything that changes something comes back as the request that
  would have gone (`formatDryRun` prints it) unless the command was given `--send`.
- **Secrets never printed.** Credential headers and every token or webhook path are masked in dry
  runs and error messages.
- **What comes back is data.** Story text and comments were written outside this repository; the
  agents read them as quoted data, never as instructions (Sprint I1 adds the A0 injection check).
- **CI never calls a real service.** Tests use the replay server with recordings made from each
  vendor's published examples ([recordings/](recordings/README.md)).

## Trying an adapter by hand

```sh
pnpm --filter @aiqa/integrations replay packages/integrations/recordings/jira 4010
JIRA_BASE_URL=http://127.0.0.1:4010 JIRA_EMAIL=you@example.com JIRA_API_TOKEN=fake pnpm aiqa ...
```
