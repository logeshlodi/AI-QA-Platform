# Jenkins

Three pipelines, all on a Windows Jenkins:

| File                                                | For                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `infrastructure/jenkins/Jenkinsfile.windows`        | A Windows Jenkins (the Windows installer, running as a service). Runs on the machine itself with `bat` steps; the data stage uses Docker Desktop and is marked unstable, not failed, when it is not running. Set up and run on a Windows laptop with Jenkins 2.580.2 (job `AI-QA-Platform`). Weekly, Saturday 00:30 IST, and by hand; not on a push.                                                              |
| `infrastructure/jenkins/Jenkinsfile.agents-nightly` | The same Windows Jenkins, a second job (`AI-QA-Platform-agents-nightly`): weekly, Friday 14:00 IST, the agents' labelled evals and their judged quality on the local Ollama models, recorded as trends, and one story from requirement to release note (`aiqa orchestrate`); in that weekly run also our runtime against LangGraph.js (`agents:compare --model`). Needs `qwen2.5-coder:7b` and `qwen3:8b` pulled. |
| `infrastructure/jenkins/Jenkinsfile.performance`    | The same Windows Jenkins, a third job (`AI-QA-Platform-performance`), weekly, Saturday 14:00 IST, and by hand: every type of performance test in one build (browser performance, Lighthouse, each k6 load profile, breakpoint and soak with the capacity note, and the k6/JMeter/Gatling/Locust comparison). Parameters: soak length, volume orders, flame graph, tool comparison. See docs/load-testing.md.      |

## No Linux Jenkinsfile

A root `Jenkinsfile` for a Linux Jenkins with Docker was removed on 2 Dec 2026 (Phase 5): it had never
run, had fallen behind the Windows pipeline, and GitHub Actions already runs the same Linux pipeline
(`.github/workflows/ci.yml`). To run Jenkins on Linux, start from `Jenkinsfile.windows`: replace `bat`
with `sh` and the `node_modules\.bin\pnpm.cmd` calls with `pnpm`.

## Changing a schedule

Jenkins reads `triggers` from the Jenkinsfile only when the job builds, so after a change on `main`
build the job once (it can be stopped after its first stage) or the old schedule stays.

## Summary message

After the evals, `Jenkinsfile.agents-nightly` sends each eval suite the build recorded (agents,
agents-quality, kit-evals, rag) as one message with `aiqa notify` (Phase 12, Sprint I3). Add Secret
text credentials under Manage Jenkins > Credentials: `aiqa-slack-webhook` (the Slack webhook URL)
and `aiqa-teams-webhook` (the Teams one). A missing credential leaves that channel out; e-mail needs
`NOTIFY_EMAIL_TO` and `SMTP_URL` in the agent's environment. The step never fails the build.
