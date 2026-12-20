---
'@aiqa/templates': minor
'@aiqa/cli': minor
---

`aiqa init <name>` starts a test project from a few questions: what it tests (web, API, mobile web on
an emulated phone, or mixed), where the app and API are, which CI system runs it (GitHub Actions,
GitLab CI, Azure Pipelines, Jenkins or none) and whether the platform's agents should read its results.
It scaffolds from the `aiqa new project` templates and adds the pipeline file. Every answer is a flag
too: with no terminal a missing answer is an error naming its flag, and `--yes` takes the defaults.
New in `@aiqa/templates`: `renderInit`, and `renderProject` takes optional extras (a phone project,
the default addresses, a JSON report); without them it renders the same files as before.
