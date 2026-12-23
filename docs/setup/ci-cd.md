# CI/CD set-up

The same suites run in three CI systems, because most teams use one of them and each has its own
habits; GitLab CI runs the quality gate and the API suite as a fourth. This page says what runs
where and when, and where each system's own set-up guide is.

## What runs where

```mermaid
flowchart LR
  PUSH[Push to main] --> GHA[GitHub Actions: CI, Mobile fake driver, Docs]
  NIGHT1[01:30 UTC nightly] --> GHA
  FRI1[Friday 00:30 IST] --> ADO[Azure DevOps on the laptop: everything, Android and a random load profile]
  FRI2[Friday 14:00 IST] --> JAG[Jenkins: agent evals and judged quality]
  SAT1[Saturday 00:30 IST] --> JEN[Jenkins on the laptop: every stage]
  SAT2[Saturday 14:00 IST] --> PERF[Jenkins: every performance test]
  WEEKLY[Sunday] --> MUT[GitHub Actions: mutation score]
  ADO & JAG & JEN & PERF --> LOCK{{Machine lock: one build at a time}}
```

| System         | Definition                                                | When                                          | Runs on                       |
| -------------- | --------------------------------------------------------- | --------------------------------------------- | ----------------------------- |
| GitHub Actions | `.github/workflows/ci.yml`                                | every push and pull request, nightly, by hand | GitHub's Linux runners        |
| GitHub Actions | `android.yml`, `kubernetes.yml`                           | nightly, by hand                              | GitHub's Linux runners        |
| GitHub Actions | `pr-review.yml` (spec review comment)                     | every pull request from this repository       | GitHub's Linux runners        |
| GitHub Actions | `mobile-fake.yml`, `docs.yml`, `mutation.yml`             | push (docs: when docs change), weekly         | GitHub's Linux runners        |
| Azure DevOps   | `infrastructure/azure-devops/azure-pipelines.windows.yml` | weekly, Friday 00:30 IST, by hand             | a self-hosted Windows agent   |
| Azure DevOps   | `azure-pipelines.yml` (repository root)                   | disabled: needs Azure billing for hosted jobs | Microsoft-hosted Linux        |
| Jenkins        | `infrastructure/jenkins/Jenkinsfile.windows`              | weekly, Saturday 00:30 IST, by hand           | a Windows machine             |
| Jenkins        | `infrastructure/jenkins/Jenkinsfile.agents-nightly`       | weekly, Friday 14:00 IST, by hand             | the same machine, with Ollama |
| Jenkins        | `infrastructure/jenkins/Jenkinsfile.performance`          | weekly, Saturday 14:00 IST, by hand           | the same machine              |
| GitLab CI      | `.gitlab-ci.yml` (repository root)                        | merge requests, the default branch, by hand   | gitlab.com's shared runners   |

## The pieces every pipeline shares

- **Only what a change needs:** when a change touches documentation pages alone, `ci.yml` runs the
  quality job and the docs build and skips the suites (`scripts/ci-scope.mjs`). The nightly run
  always runs everything.
- **Stages:** install, type-check, lint, unit tests, API, UI (sharded), then the heavier suites
  (data, contracts, load, security, Android) where the machine can run them.
- **Reports:** JUnit for the CI system's own test tab, the Playwright HTML report, the run history
  (trends and flaky tests), traces and videos of failures, and Allure results (GitHub Actions).
- **Secrets:** none are needed for the suites; the test credentials are local to the Docker stack.
  Anything real goes in the CI system's own secret store, never in a file.
- **One build at a time on a shared machine:** Jenkins and the Azure DevOps agent run on one laptop,
  so every pipeline takes `scripts/ci-lock.mjs` first and frees it first in its final steps. Why that
  was needed, and every other lesson from real failures, is in [lessons from CI](../ci-lessons.md).

## Setting each one up

- **GitHub Actions:** nothing to install. Fork or push the repository and the workflows run. The
  [GitHub Actions notes](../../infrastructure/github-actions/README.md) explain each job.
- **Azure DevOps:** create a project, add a pipeline from the YAML file, and for the Windows pipeline
  register a self-hosted agent: [step by step](../../infrastructure/azure-devops/README.md). The
  Linux pipeline runs on Microsoft's agents, which a new organisation gets only after linking an Azure
  subscription for billing; that is why it is kept disabled here. After changing a pipeline's
  `schedules:` or `trigger:` block, open its **Scheduled runs** and select **Sync schedules** once.
- **Jenkins:** a Pipeline job per Jenkinsfile, "Pipeline script from SCM", this repository, branch
  `main`: [step by step](../../infrastructure/jenkins/README.md).
- **GitLab CI:** a gitlab.com project that mirrors this repository runs the quality gate and the API
  suite: [step by step](../../infrastructure/gitlab/README.md).

Next: [enterprise deployment](../enterprise-deployment.md), running it for a team.
