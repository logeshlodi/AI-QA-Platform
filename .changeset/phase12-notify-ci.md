---
'@aiqa/cli': minor
---

`aiqa notify` runs in CI: on a failed API, UI or data job in GitHub Actions (`main` and the nightly,
never pull requests), after the Azure DevOps Windows nightly and after the Jenkins agents nightly.
New options: `--suite` takes several suites (one message each) and `--since` keeps to the runs the
current build recorded. An empty secret, or Azure DevOps' unexpanded `$(NAME)`, counts as not set.
