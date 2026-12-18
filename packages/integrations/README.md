# @aiqa/integrations

How the platform reaches the tools a team already uses: Jira and Azure Boards for stories and bugs,
Slack and Teams for messages (Phase 12, [integrations-plan.md](../../docs/integrations-plan.md)).
Sprint I0 is the foundation every adapter builds on; the adapters come in Sprints I1 to I3. Jira and
Azure Boards came first (Sprint I1).

| Piece                                 | What it does                                                                                                                                                          |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TrackerAdapter`, `checkedTracker`    | One interface for every tracker: read a story, create a bug with attachments, link it to a story, comment, read an issue's state. Checked with zod.                   |
| `MemoryTracker`                       | A tracker kept in memory: the reference the real adapters follow, and a stand-in for other packages' tests.                                                           |
| `integrationSettings`, `allowedHosts` | Which integrations are on, from the environment (`.env.example`). Half a configuration is an error that names what is missing.                                        |
| `IntegrationClient`                   | Every request: refused unless its host is configured, a dry run for any write unless sent, secrets masked when printed, every answer checked with zod.                |
| `startReplay`, `loadRecordings`       | A local server that answers with recorded responses, so every adapter is tested in CI without an account.                                                             |
| `JiraTracker`                         | Jira Cloud (REST API v3): reads a story and its acceptance criteria, files a bug with its evidence attached, links it to the story, comments, reads an issue's state. |
| `adfToText`, `textToAdf`              | Atlassian Document Format to plain text and back; text written back is never read as markup, so it cannot add links or mentions.                                      |
| `AzureBoardsTracker`                  | Azure Boards (work item tracking REST API 7.1): the same five calls for User Story and Bug work items, with evidence uploaded and attached.                           |
| `htmlToText`, `textToHtml`            | The HTML Azure Boards keeps, to plain text and back; text written back is escaped, so it cannot add links or scripts.                                                 |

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

## Jira

```ts
const settings = integrationSettings();
const jira = checkedTracker(
  new JiraTracker(settings.jira!, { allowedHosts: allowedHosts(settings), project: 'SHOP' }),
);
const story = await jira.readStory('SHOP-12');
const outcome = await jira.createBug(draft); // a dry run until the tracker is made with send: true
```

- **Acceptance criteria** come from a custom field when `acceptanceCriteriaField` names one
  (`customfield_10035`), otherwise from the list or paragraphs under an "Acceptance criteria"
  heading in the description. A Gherkin scenario stays one criterion.
- **A bug** is filed as the project's Bug type with its steps, expected and actual result in the
  description, priority from its severity (critical Highest, major High, minor Low, trivial Lowest;
  `priority: false` for projects that refuse the field), then its evidence is attached and it is
  linked to its story (`linkType`, Relates by default). If a later step fails, the error names the
  bug that was already created, so nobody files it twice.
- **Resolved** means the status is in Jira's done category, or the issue has a resolution.

## Azure Boards

`AZURE_BOARDS_URL` is the project's URL (`https://dev.azure.com/your-org/your-project`) and
`AZURE_BOARDS_TOKEN` a personal access token with Work Items read and write.

- **Acceptance criteria** come from the work item's Acceptance Criteria field, otherwise from an
  "Acceptance criteria" heading in its description, as for Jira.
- **A bug** is a Bug work item (`bugType` for the Basic process's Issue) with its steps, expected and
  actual result in Repro Steps, Severity and Priority from its severity (`severity: false` for
  processes without them), the labels as tags, and the story link in the same request. Its evidence
  is uploaded and then attached; if that fails, the error names the work item already created.
- **Resolved** means the state is Done, Closed, Resolved, Removed or Completed (`resolvedStates` for
  a process with other names).
