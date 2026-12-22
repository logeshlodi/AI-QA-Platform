# CI/CD 2: four CI systems compared

Chapter-template: v1

## About this chapter

- **Read time:** 35 minutes
- **Difficulty:** Intermediate
- **Prerequisites:** [How a pipeline runs](01-how-a-pipeline-runs.md)
- **Learning objectives:** by the end you can
  - read an Azure DevOps pipeline and map its stages, jobs and parallel shards to [GitHub](../../glossary.md#github) Actions;
  - read a GitLab [CI](../../glossary.md#ci) file: stages, `needs`, cache policies and test reports;
  - read a declarative Jenkinsfile: agent, options, triggers, stages, `post` and credentials.

This [repository](../../glossary.md#repository) runs the same suites on four CI systems. The ideas from chapter 1 are the same in each;
the words and the file format differ.

| Idea            | GitHub Actions                     | Azure DevOps                      | GitLab CI                                      | Jenkins (declarative)              |
| --------------- | ---------------------------------- | --------------------------------- | ---------------------------------------------- | ---------------------------------- |
| File            | `.github/workflows/*.yml`          | `azure-pipelines.yml`             | `.gitlab-ci.yml`                               | `Jenkinsfile`                      |
| Group of jobs   | (jobs with `needs`)                | stage                             | stage                                          | stage                              |
| Unit of work    | job                                | job                               | job                                            | stage's steps                      |
| Machine         | [runner](../../glossary.md#runner) | agent (pool)                      | runner                                         | agent (node)                       |
| Order           | `needs:`                           | `dependsOn:`                      | `stages:` and `needs:`                         | stage order                        |
| Parallel copies | `strategy.matrix`                  | `strategy: { parallel: 3 }`       | `parallel: 3`                                  | `parallel { }` or `matrix { }`     |
| Reuse           | composite action                   | template                          | `default:`, `extends:`                         | shared library                     |
| Secrets         | `secrets.X`                        | secret variables, variable groups | masked CI/[CD](../../glossary.md#cd) variables | `credentials()`, `withCredentials` |

## Concept: Azure DevOps

### What it is

Azure DevOps Pipelines is Microsoft's CI system. A pipeline file has **stages**, each with **jobs**, each
with **steps** (`script`, or a `task` such as `PublishTestResults@2`). Jobs run on **agents** from a
**pool**: Microsoft-hosted or your own machine. **Templates** are files of steps other pipelines include.

### Why we need it

Many companies, especially those on Microsoft's cloud, use Azure DevOps for code, boards and pipelines.
A test engineer moving between teams meets it often.

### Simple explanation

```yaml
trigger: { branches: { include: [main] } }
pr: { branches: { include: [main] } }
pool: { vmImage: ubuntu-latest }

stages:
  - stage: quality
    jobs:
      - job: quality
        steps:
          - template: infrastructure/azure-devops/setup.yml # shared install steps
          - script: pnpm lint
            displayName: Lint
  - stage: tests
    dependsOn: quality
    jobs:
      - job: ui
        strategy: { parallel: 3 } # three copies of this job
        container: { image: $(PW_IMAGE), options: --ipc=host }
        steps:
          - script: pnpm --filter @aiqa/playwright-framework exec playwright test --shard=$(System.JobPositionInPhase)/$(System.TotalJobsInPhase)
          - task: PublishTestResults@2
            condition: always()
            inputs:
              {
                testResultsFormat: JUnit,
                testResultsFiles: packages/playwright-framework/test-results/junit.xml,
              }
```

### Analogy

The same recipe written by a different chef: "stage" instead of "group of jobs", "agent" instead of
"runner", "condition: always()" instead of "if: always()". The dish is the same.

### Diagram

```mermaid
flowchart LR
  T["trigger: main, pr, nightly"] --> Q["stage quality: job quality"]
  Q --> TS["stage tests"]
  TS --> API[job api]
  TS --> UI["job ui, parallel 3: shards 1, 2, 3"]
  UI --> R[job ui_report: merge]
  TS --> D[job data]
```

### Real-world example

A team copied a GitHub workflow into Azure DevOps and the shards all ran the whole suite. GitHub's
`matrix.shard` has no meaning there; the shard number comes from `System.JobPositionInPhase`.

### Enterprise and production example

Companies use self-hosted agent pools for tests that need internal networks and variable groups linked to
Azure Key Vault for secrets. They keep templates kept in a shared repository so every team's pipeline installs
tools the same way.

### In this repository

- `azure-pipelines.yml`: the same stages as `ci.yml` (quality, then [API](../../glossary.md#api), [UI](../../glossary.md#ui) shards, report, data, load).
- `infrastructure/azure-devops/setup.yml`: the shared template, with a pnpm store `Cache@2` keyed on the
  agent's [OS](../../glossary.md#os) and the lockfile, and optional browsers.
- The UI job runs in the [Playwright](../../glossary.md#playwright) Docker image named in `PW_IMAGE`, kept equal to `@playwright/test`.
- The file's header says why the hosted pipeline is kept disabled (hosted agents need a billing
  subscription), and `infrastructure/azure-devops/README.md` explains the self-hosted agent on the laptop.

### When to use it and when not to

- Where the team already uses Azure DevOps for code or boards.
- Self-hosted agents when tests need machines or networks a hosted agent cannot reach.
- Not as a second system to keep in step unless someone owns it.

### Advantages and disadvantages

| Advantages                                          | Disadvantages                                           |
| --------------------------------------------------- | ------------------------------------------------------- |
| Built-in test result tabs and boards in one product | Hosted agents need a subscription for new organisations |
| Templates and variable groups for large companies   | Two syntaxes (`$(var)` and `${{ }}`) confuse newcomers  |

### Common mistakes

1. Using `$(var)` where a template needs a compile-time `${{ parameters.x }}`.
2. Forgetting `condition: always()` on test result publishing.
3. A self-hosted agent shared by two pipelines that use the same ports or emulator.

### Best practices

- One setup template for every job.
- Publish JUnit from every test job, so the Tests tab shows each failure.

### Production recommendations

Pin tool versions in templates and link secrets from a vault rather than typing them into the pipeline.
Give self-hosted agents a lock so two builds do not share one machine at once.

### Told three ways

- **To a junior engineer:** stages hold jobs, jobs hold steps, agents run them.
- **To a senior engineer:** stages with `dependsOn`, `parallel` shards by job position, setup templates,
  JUnit publishing, a container image matching the Playwright version.
- **In an interview:** "Our Azure pipeline mirrors GitHub's: a quality stage, then tests. The UI job runs
  as three parallel copies, each choosing its shard from System.JobPositionInPhase. They run in the
  Playwright image and publish JUnit even on failure."

### Questions

- **Interview:** How does a parallel job know which shard it is?
  <details><summary>Answer</summary>From `System.JobPositionInPhase` and `System.TotalJobsInPhase`.</details>
- **Coding:** Make a stage wait for `quality`.
  <details><summary>Answer</summary>`dependsOn: quality`</details>
- **Scenario:** The Tests tab is empty after a failed run. Why?
  <details><summary>Answer</summary>`PublishTestResults` has no `condition: always()`, so it was skipped.</details>

## Concept: GitLab CI

### What it is

GitLab CI reads `.gitlab-ci.yml`. Jobs are top-level keys, each with a `stage` and a `script`. Jobs in a
stage run in parallel; `needs` lets a job start as soon as the jobs it names finish. `workflow: rules`
decide when a pipeline runs at all. `cache` and `artifacts` work as in chapter 1, and `artifacts:reports:junit`
shows test results in the merge request.

### Why we need it

Many teams host their code on GitLab, often on their own servers, and use its built-in CI. The file is
short and readable, which makes it a good second system to learn.

### Simple explanation

```yaml
default:
  image: node:24
  before_script:
    - pnpm install --frozen-lockfile
  cache: { key: { files: [pnpm-lock.yaml] }, paths: [.pnpm-store], policy: pull } # read only

workflow:
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH

stages: [quality, test]

lint:
  stage: quality
  cache: { key: { files: [pnpm-lock.yaml] }, paths: [.pnpm-store], policy: pull-push } # the one writer
  script: [pnpm lint]

api:
  stage: test
  needs: [lint, typecheck, unit]
  script: [pnpm test:api]
  artifacts:
    when: always
    reports: { junit: packages/api-framework/test-results/junit.xml }
```

### Analogy

A shared fridge with one rule: everyone may take food from it, and only one person restocks it, so two
people never fill the same shelf at once. That is the cache's `pull` and `pull-push`.

### Diagram

```mermaid
flowchart LR
  subgraph quality
    L["lint (writes the cache)"]
    TC[typecheck]
    U[unit]
  end
  subgraph test
    A[api]
  end
  L --> A
  TC --> A
  U --> A
  A --> MR["merge request: JUnit results shown"]
```

### Real-world example

Three parallel jobs all saved the package cache at the end of a run. They overwrote each other, and the
cache was sometimes incomplete. Making one job `pull-push` and the rest `pull` fixed it.

### Enterprise and production example

Companies run their own GitLab runners in Kubernetes, use `include:` to share pipeline parts across
projects, and keep protected variables for deploy credentials that only protected branches can read.

### In this repository

- `.gitlab-ci.yml`: the quality gate and the API suite, as a team on GitLab would run them, kept green
  against the same commands as GitHub.
- `default:` installs pnpm at the version the repository pins; only `lint` writes the cache
  (`policy: pull-push`), so parallel jobs never race to save it.
- `infrastructure/gitlab/README.md` says how to run it on gitlab.com, and `docs/ci-lessons.md`
  records what running it taught.

### When to use it and when not to

- Where the code lives on GitLab.
- `needs` to start jobs early instead of waiting for a whole stage.
- Not a cache written by every parallel job.

### Advantages and disadvantages

| Advantages                              | Disadvantages                                       |
| --------------------------------------- | --------------------------------------------------- |
| Short, readable file; built into GitLab | Shared runners on gitlab.com have minute limits     |
| Test reports shown in the merge request | `rules` and `only/except` styles mixed in old files |

### Common mistakes

1. Every job writing the cache.
2. `artifacts` without `when: always`, so failed runs keep nothing.
3. Forgetting `workflow: rules`, so pipelines run twice for a branch with a merge request.

### Best practices

- `interruptible: true`, so a new push cancels an old pipeline.
- Expire artefacts (`expire_in`) to keep storage small.

### Production recommendations

Use `include:` templates for shared steps, protected variables for secrets, and your own runners for
tests that need private networks.

### Told three ways

- **To a junior engineer:** stages run in order; jobs in a stage run together.
- **To a senior engineer:** `workflow: rules`, `needs` for a graph, one cache writer, JUnit reports in
  merge requests, interruptible jobs.
- **In an interview:** "Our GitLab file runs lint, typecheck and [unit tests](../../glossary.md#unit-test) in a quality stage, then the
  API suite with needs on all three. Only lint writes the pnpm cache, so parallel jobs don't race. JUnit
  results show in the merge request."

### Questions

- **Interview:** What does `needs` change in GitLab?
  <details><summary>Answer</summary>A job starts when the named jobs finish, without waiting for the whole stage.</details>
- **Coding:** Keep a report even when the job fails.
  <details><summary>Answer</summary>`artifacts: { when: always, paths: [playwright-report/] }`</details>
- **Scenario:** Pipelines run twice per push. Fix it.
  <details><summary>Answer</summary>Add `workflow: rules` for merge requests and the default branch only.</details>

## Concept: Jenkins

### What it is

Jenkins is a CI server you run yourself. A **declarative pipeline** in a `Jenkinsfile` (Groovy) has an
`agent` (which machine), `options` (timeouts, history), `triggers` (when), `parameters`, `environment`,
and `stages` with `steps`. `post { always { … } }` runs after a stage whatever happened, and
`credentials` come from Jenkins's own store.

### Why we need it

Jenkins is still the most common CI server in large companies, often running on machines with special
hardware or access: Windows machines, emulators, internal networks.

### Simple explanation

```groovy
pipeline {
  agent { node { label ''; customWorkspace 'C:\\jenkins\\aiqa' } }
  options {
    timeout(time: 330, unit: 'MINUTES')
    disableConcurrentBuilds()
  }
  triggers { pollSCM('H/15 * * * *') } // check for new commits about every 15 minutes
  parameters { booleanParam(name: 'RUN_UI', defaultValue: true, description: 'Full UI suite') }

  stages {
    stage('Quality') {
      steps { bat 'node_modules\\.bin\\pnpm.cmd lint' } // bat on Windows, sh on Linux
    }
    stage('UI specs') {
      when { expression { params.RUN_UI != false } }
      steps { bat 'node_modules\\.bin\\pnpm.cmd test:ui' }
      post { always { junit allowEmptyResults: true, testResults: 'packages/playwright-framework/test-results/junit.xml' } }
    }
  }
}
```

### Analogy

GitHub Actions is a hotel: rooms ready, cleaned after you. Jenkins is your own house: you choose the
furniture and fix the boiler yourself, and you can keep things there that no hotel has.

### Diagram

```mermaid
flowchart TB
  P["pollSCM: new commit?"] --> W["Wait for the machine (lock)"]
  W --> I[Install] --> Q[Quality] --> A["API specs: post junit"]
  A --> U["UI specs (if RUN_UI): post junit"]
  U --> QU["Quarantined tests: unstable, not failed"]
  QU --> D["Data suites: unstable if Docker Desktop is not running"]
```

### Real-world example

A team's Jenkins jobs failed every time a shared emulator was in use by another job. Adding a lock stage
("wait for the machine") and `disableConcurrentBuilds()` turned random failures into a short wait.

### Enterprise and production example

Companies keep Jenkins for machines the cloud cannot offer and share steps through shared libraries. They
store tokens as credentials bound only inside `withCredentials`, and mark a build unstable (yellow)
rather than failed when an optional part could not run.

### In this repository

- `infrastructure/jenkins/Jenkinsfile.windows`: the per-push pipeline on a Windows Jenkins, with `bat`
  steps, a 330-minute timeout, `pollSCM` and parameters to choose suites. Its data stage is marked
  unstable, not failed, when Docker Desktop is not running.
- `Jenkinsfile.agents-nightly` sends the nightly summary with `withCredentials`, only for the
  credentials that exist; `Jenkinsfile.performance` runs every kind of performance test by hand.
- `infrastructure/jenkins/README.md` explains why there is no Linux Jenkinsfile, and how to make one
  from the Windows file.

### When to use it and when not to

- When tests need a machine you own: Windows, an emulator, a private network.
- When the company already runs Jenkins.
- Not a new Jenkins for a project a hosted CI can run; someone must maintain the server.

### Advantages and disadvantages

| Advantages                                           | Disadvantages                                         |
| ---------------------------------------------------- | ----------------------------------------------------- |
| Runs anywhere, on any hardware; thousands of plugins | You maintain the server, plugins and security updates |
| Parameters and manual builds are easy                | Groovy and plugin versions add their own failures     |

### Common mistakes

1. `sh` steps on a Windows agent (use `bat` or `powershell`).
2. No `post { always { junit … } }`, so failures have no test report.
3. Secrets in `environment { }` as plain text.

### Best practices

- Declarative pipelines over scripted ones: easier to read and validate.
- `disableConcurrentBuilds()` for jobs that share one machine's resources.

### Production recommendations

Keep Jenkins and its plugins updated, back up its configuration as code, and run builds on agents, not
on the controller, wherever you can.

### Told three ways

- **To a junior engineer:** a Jenkinsfile lists stages; each stage runs commands on a machine you own.
- **To a senior engineer:** declarative pipeline, agent with a workspace, options for timeout and
  concurrency, parameters, `post` junit, unstable for optional parts, credentials bound per use.
- **In an interview:** "Our Jenkins runs on a Windows machine with Docker and an Android emulator, which
  hosted CI can't offer. The declarative pipeline waits for the machine and publishes JUnit in post
  always. Optional parts, like data suites without Docker, mark the build unstable instead of failing."

### Questions

- **Interview:** What does `post { always { … } }` do?
  <details><summary>Answer</summary>Runs after the stage whether it passed or failed, for example to publish JUnit.</details>
- **Coding:** Use a Secret text credential `aiqa-slack-webhook` as `SLACK_WEBHOOK_URL` in one step.
  <details><summary>Answer</summary>`withCredentials([string(credentialsId: 'aiqa-slack-webhook', variable: 'SLACK_WEBHOOK_URL')]) { bat '…' }`</details>
- **Scenario:** Two builds share an emulator and fail at random. Fix it.
  <details><summary>Answer</summary>`disableConcurrentBuilds()` and a lock on the machine before the build starts.</details>

## Exercises

1. Fill in the comparison table above from memory.
2. Find the UI shard step in each of the four files and say how each knows its shard number.

## Hands-on lab

Read `docs/ci-lessons.md` and pick one lesson. Find the change in the pipeline file that came from it.

## Mini project

Translate the `quality` job of `ci.yml` into a GitLab job and a Jenkins stage, and list what changed
besides the syntax.

## Quiz

1. What is a stage in Azure DevOps? <details><summary>Answer</summary>A group of jobs that runs after the stages it depends on.</details>
2. Which GitLab job writes the cache here? <details><summary>Answer</summary>`lint`.</details>
3. Why does this repository use Jenkins? <details><summary>Answer</summary>To run on a Windows machine with Docker and an Android emulator.</details>

## Flashcards

| Front                    | Back                                           |
| ------------------------ | ---------------------------------------------- |
| Azure `parallel: 3`      | Three copies of a job; shard from job position |
| Azure template           | A shared file of steps                         |
| GitLab `needs`           | Start when named jobs finish                   |
| GitLab cache `pull-push` | This job also saves the cache                  |
| Jenkins `post always`    | Runs after the stage whatever happened         |

## Summary

All four systems have triggers, jobs, steps, machines, parallel copies, caches, artefacts and secrets;
only the words differ. Azure DevOps uses stages, templates and parallel jobs; GitLab uses stages, `needs`
and cache policies; Jenkins runs declarative stages on machines you own.

## Revision

In a week, explain the comparison table without looking.

## See also

- [The course index](README.md).
- `docs/ci-lessons.md`, what running these pipelines taught.
