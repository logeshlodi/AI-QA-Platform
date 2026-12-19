# azure-devops

Two Azure Pipelines definitions, mirroring the GitHub Actions workflow:

| File                                                      | Runs on                                      | What it runs                                                                                                                                                                                                                   |
| --------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `azure-pipelines.yml` (repository root)                   | Microsoft-hosted `ubuntu-latest`             | Quality stage, then API, three UI shards in the Playwright image, merged report, data suites.                                                                                                                                  |
| `infrastructure/azure-devops/azure-pipelines.windows.yml` | A self-hosted Windows agent (`Default` pool) | One job: install, quality, API, UI, and the data suites when Docker Desktop is running. Nightly at 02:00 IST with everything on (Android and the load test included) and by hand; Jenkins on the same laptop builds each push. |

`setup.yml` and `publish.yml` are the shared step templates of the Linux pipeline.

## Getting it running on a new organisation

1. **Microsoft-hosted agents need billing set up first.** A new organisation has no Microsoft-hosted
   parallel job, and its runs fail with "No hosted parallelism has been purchased or granted". The old
   request form is retired: the free grant now comes when the organisation is linked to an Azure
   subscription (Organization settings > Billing). For a private project the free tier is one job,
   60 minutes per run, 1,800 minutes a month; keep paid jobs at 0 and nothing is charged. This
   repository's own Linux pipeline is kept **disabled** for that reason: GitHub Actions already runs
   the same Linux suites free, and the Windows pipeline below covers Azure DevOps on the laptop agent.
2. **Self-hosted agent (one is free):** download the agent from
   https://github.com/microsoft/azure-pipelines-agent/releases, unzip it (for example to `C:\azagent`),
   and run `config.cmd`. It asks for the organisation URL, a personal access token with the
   _Agent Pools (Read & manage)_ scope, the pool (`Default`), and whether to run as a service. Run the
   service as your own Windows account so it can use Docker Desktop and your Playwright browsers.
3. **Pipelines:** Pipelines > New pipeline > GitHub > this repository > Existing Azure Pipelines YAML
   file, once for `/azure-pipelines.yml` and once for
   `/infrastructure/azure-devops/azure-pipelines.windows.yml`.

## Nightly summary

The Windows pipeline's last steps send each suite it ran (api, ui, perf, data, mobile) as one message
with `aiqa notify` (Phase 12, Sprint I3). Add the variables under Pipelines > the pipeline > Edit >
Variables, as secrets: `SLACK_WEBHOOK_URL`, `TEAMS_WEBHOOK_URL`, or `NOTIFY_EMAIL_TO` with
`SMTP_URL`. A variable that is not added reaches the step as `$(NAME)`, which `aiqa notify` reads as
not set, so that channel is skipped. The step never fails the build.
