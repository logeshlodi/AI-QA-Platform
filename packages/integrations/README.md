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
| `TestManagementAdapter`               | One interface for TestRail, Xray and Zephyr Scale: read a test case (in the shape the A4 readers produce), publish a run's results.                                   |
| `resultsFromPlaywright`               | A run's results from Playwright's JSON report, one per case its tests name (title, tag or annotation); a case run in several browsers gets the worst result.          |
| `TestRailAdapter`                     | TestRail (API v2): reads a case with its steps, adds results to a test run.                                                                                           |
| `XrayAdapter`                         | Xray Cloud (API v2): signs in with the API key for a token, reads a test (GraphQL), imports results into a test execution.                                            |
| `ZephyrAdapter`                       | Zephyr Scale Cloud (API v2): reads a test case and its steps, records an execution per result in a test cycle.                                                        |
| `notify`, `NotifyRun`                 | One run's message (what ran, the top five failures, what changed since the last run) to Slack (Block Kit), Teams (an Adaptive Card) and e-mail (nodemailer).          |
| `GitHubPulls`, `githubRepoOf`         | Pull requests on github.com for `aiqa automate-approve --pr`: the repository from the origin remote, the request a dry run unless sent, the token masked.             |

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

## Story ids as input

```sh
pnpm aiqa orchestrate --story SHOP-12 --approve execute         # plans tests from the story's criteria
pnpm aiqa automate SHOP-14 --generate                          # its Gherkin scenarios become specs
pnpm aiqa automate SHOP-12 --test-case C1 --test-tool testrail # or the test case written for it
pnpm aiqa orchestrate --story 123 --tracker azure
```

The story (or test case) is read through the adapter and written under `.aiqa/stories/`: a
feature file when every criterion is a Gherkin scenario, Markdown with an "Acceptance criteria" list
otherwise, and plain steps for a test case. The existing readers take it from there. Its text goes
through the injection check first: when it holds text that looks like instructions to an agent, the
command says so, and the agents' guardrails pass it to a model as quoted data with a warning. A path
that exists in the repository is always read as a file.

## Filing the Bug agent's reports

```sh
pnpm aiqa agents bug --file jira --story SHOP-12                    # dry run: prints the requests
pnpm aiqa agents bug --file jira --story SHOP-12 --send             # files each report
pnpm aiqa agents file-bug .aiqa/bugs/2026-12-18-cart-badge.md --file azure --send
pnpm aiqa orchestrate --story docs/examples/sort-products.feature --file-bugs jira --project SHOP --send
```

Each report becomes a Bug with its steps, expected and actual results, the test, the run and the
error, with personal data masked. The trace,
screenshot and log that exist are attached; the Markdown report is not, since it is not masked. With
`--story` the bug is linked to the story; for Jira the project comes from `--project` or the story's
key. The issue key is written beside the report (`<report>.issue.json`), so filing the same report
again prints the key instead of filing a second bug. In the orchestrated run the bug step asks for a
yes before it files (`--approve bug` agrees up front); a report that cannot be filed stays written,
and the run goes on with the reason in its log.

## Test results: TestRail, Xray and Zephyr Scale

```sh
pnpm aiqa results publish --to testrail --report results.json --run 12            # dry run
pnpm aiqa results publish --to xray --report results.json --execution SHOP-40 --send
pnpm aiqa results publish --to zephyr --report results.json --cycle SHOP-R4 --send
```

A test names its case in its title (`C12 adds an item`), a tag (`@C12`) or an annotation
(`{ type: 'testrail', description: 'C12' }`; `xray`, `zephyr` or `case` work the same way).

- **TestRail** (`TESTRAIL_URL`, `TESTRAIL_USER`, `TESTRAIL_API_KEY`): results go to the run named with
  `--run` as Passed, Failed or Blocked, with the test's time; skipped tests send nothing, since
  TestRail cannot set a result back to Untested.
- **Xray Cloud** (`XRAY_CLIENT_ID`, `XRAY_CLIENT_SECRET`, an API key from Xray's settings): the key is
  exchanged for a token only when something is sent; results go to `--execution`, or to a new
  execution in `--project` (and `--plan`) as PASSED, FAILED, ABORTED or TODO.
- **Zephyr Scale Cloud** (`ZEPHYR_API_TOKEN`): one test execution per result in `--cycle`, as Pass,
  Fail, Blocked or Not Executed. If one is refused, the error says how many were already recorded.
- Projects that renamed the statuses pass `statuses` to the adapter.

## Run notifications: Slack, Teams and e-mail

```sh
pnpm aiqa notify --suite ui                                   # dry run: prints each message
pnpm aiqa notify --suite ui --to slack --only-failures --send # what CI runs when a suite fails
```

One message for every channel, built from the run history: the suite, branch and commit, the
counts, the top five failures (new ones first, each with the first line of its error and a link to
the report), and what changed since the suite's run before (newly failing and fixed tests). The link
is `--report-url`, or the CI run's page on GitHub Actions, Jenkins and Azure DevOps.

- **Slack** (`SLACK_WEBHOOK_URL`, an incoming webhook): Block Kit sections, with plain text for
  notifications. Slack's reason for a refusal (`invalid_payload`, `no_service`) is in the error.
- **Teams** (`TEAMS_WEBHOOK_URL`): an Adaptive Card, to a Workflows webhook or a classic connector.
- **E-mail** (`NOTIFY_EMAIL_TO`, comma separated): text and HTML over SMTP. `SMTP_URL` and `MAIL_FROM`
  are the web app's; `SMTP_URL` defaults to the stack's Mailpit (`smtp://localhost:1025`), which
  keeps the message and delivers nothing onward. Any other server must take TLS (`smtps://`, or
  STARTTLS, which is required), and its password is masked when printed.
  The web app's `notify-email` test sends a fixed run to Mailpit and compares the text and HTML
  it reads back with reviewed baselines in `apps/web/tests/e2e/baselines`.
- A channel that is not configured is skipped and named, so the same step in a fork or a pull
  request without the secrets sends nothing and passes.
- In CI it runs in three places: GitHub Actions' API, UI and data jobs on failure (`main` and the
  nightly), the Azure DevOps Windows nightly, and the Jenkins agents nightly. `--since` keeps each to
  the runs its own build recorded, and an empty secret (GitHub) or an unexpanded `$(NAME)` (Azure
  DevOps) counts as not set. Setup: each CI folder's README under `infrastructure/`.

## Knowledge for the index: Jira, Confluence and the GitHub Wiki

```sh
pnpm aiqa rag sync jira confluence wiki   # or no names: the sources in RAG_SOURCES
pnpm aiqa rag sync jira --full            # fetch everything again, drop issues that are gone
pnpm aiqa rag index
```

`src/knowledge.ts` and `src/wiki.ts` fetch, with reads only, into `.aiqa/knowledge/<source>/`
(git-ignored); the knowledge index reads that folder for the sources `RAG_SOURCES` names.

- **Jira** (`RAG_JIRA_JQL`, a JQL query, and the `JIRA_*` site): one file per issue with its summary,
  type, status, labels and description. After the first sync only issues updated since the day
  before the last one are fetched.
- **Confluence** (`RAG_CONFLUENCE_SPACES`, like `ENG,QA`): Confluence Cloud is on the Jira site, so it
  uses the same settings and host. Each sync lists the spaces' pages and fetches the body only of
  pages with a new version; a page that is no longer listed leaves the cache.
- **GitHub Wiki** (`RAG_WIKI_URL`, or the `.wiki.git` next to this repository's origin): a shallow
  clone, moved to the newest commit on each sync. Only `https://` URLs or a folder on this machine
  are taken, so a setting cannot make git run a command.

What a tracker holds was written by other people, so the index marks all of it untrusted.

## Jira requirements memory and the pre-commit check

```sh
pnpm aiqa jira login                   # keep the API token in the OS secret store, not in .env
pnpm aiqa jira pull --sprint 12        # or --epic SHOP-1; reads only
pnpm aiqa jira hook install            # turn the pre-commit check on for this clone
pnpm aiqa jira check --staged          # what the hook runs
pnpm aiqa jira clear [SHOP-12]         # empty the memory, or drop one story
pnpm aiqa jira logout                  # remove the stored token
```

`jira login` reads the API token (typing hidden, or one line piped in), checks it with a read of
`/rest/api/3/myself`, and only then keeps it in the OS secret store (Windows Credential Manager,
macOS Keychain, libsecret) through `@napi-rs/keyring`, under `aiqa-jira` and the site and email from
`.env`. Every command that reads Jira then uses it when `.env` sets `JIRA_BASE_URL` and `JIRA_EMAIL`
but no `JIRA_API_TOKEN`; a token in `.env` or the shell still wins. The native module loads only
when that lookup is needed, and a machine with no secret store (a CI runner) behaves as before.

`jira pull` writes each story to `memories/requirements/<key>.json` (git-ignored, so a team's
stories stay on the machine that pulled them) with its acceptance criteria numbered by the A0 story
parser. The JQL is built from the sprint's number or the epic's key alone, both checked, so no other
text reaches the query.

`jira check` follows the `requirements-checker` skill's steps with rules only, no model: it takes each
criterion's domain words, finds two of them in the lines a staged file adds (the criterion is
touched), then looks for a test file holding them. It prints the touched criteria and which have no
test found. It is a warning: the hook ignores its exit code and a failure inside it is reported, not
raised, so a commit always goes ahead. The hook line in `.husky/pre-commit` runs only where
`.aiqa/jira-hook` exists, so nobody gets it without `jira hook install`.
