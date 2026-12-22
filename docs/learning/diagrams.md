# Diagrams

Every diagram in the learning track and the architecture pages, by topic and by kind. All are Mermaid,
so they render on GitHub and on the docs site, and change with the text around them. Two are generated
from the repository itself on every docs build: the workspace dependency graph and the folder structure.

## Generated from the repository

- [Workspace graph and folder structure](repo-guide/diagrams.md): each pnpm workspace package and the
  workspace packages it depends on, and the top-level folders with their areas. Written by
  `pnpm learning:guide` (`workspaceGraph` and `folderGraph` in `scripts/learning/repo-guide-lib.mjs`),
  so they are never out of date.

## Architecture

| Topic                  | Page                                                              | Kinds                        |
| ---------------------- | ----------------------------------------------------------------- | ---------------------------- |
| The framework          | [Architecture: the framework](../architecture/framework.md)       | architecture, sequence, flow |
| AI, agents and healing | [Architecture: AI and healing](../architecture/ai-and-healing.md) | flow, sequence               |
| CI/CD                  | [Architecture: CI/CD](../architecture/ci-cd.md)                   | flow, sequence               |
| Observability          | [Architecture: observability](../architecture/observability.md)   | flow, sequence               |
| Retrieval (RAG)        | [Architecture: RAG](../architecture/rag.md)                       | pipeline, who calls it       |
| Integrations           | [Architecture: integrations](../architecture/integrations.md)     | who calls what, testing      |
| Mobile                 | [Architecture: mobile](../architecture/mobile.md)                 | architecture                 |

## By topic, in the courses

Every concept in a course chapter has a diagram, under its "Diagram" heading. The ones to start with:

| Topic                     | Execution flow or sequence                                                                               | Architecture or structure                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| A test run, end to end    | [The framework 2: the execution lifecycle](courses/framework/02-reporting-ai-and-the-run.md)             | [The framework 1: layers](courses/framework/01-design-start-up-fixtures.md)                    |
| Start-up and set-up       | [The framework 1: start-up](courses/framework/01-design-start-up-fixtures.md)                            | [Playwright 8: architecture](courses/playwright/08-architecture-mcp-healing.md)                |
| Fixtures                  | [The framework 1: fixtures and hooks](courses/framework/01-design-start-up-fixtures.md)                  | [Playwright 3: fixtures and page objects](courses/playwright/03-fixtures-page-objects-auth.md) |
| Self-healing              | [The framework 2: the AI layer](courses/framework/02-reporting-ai-and-the-run.md)                        | [Architecture: AI and healing](../architecture/ai-and-healing.md)                              |
| Async code                | [TypeScript 3: promises](courses/typescript/03-async-and-errors.md)                                      | [TypeScript 2: classes](courses/typescript/02-functions-objects-classes.md)                    |
| A CI pipeline             | [CI/CD 1: how a pipeline runs](courses/ci-cd/01-how-a-pipeline-runs.md)                                  | [CI/CD 2: four CI systems](courses/ci-cd/02-four-ci-systems.md)                                |
| Containers                | [Docker 1: tests in a container](courses/docker/01-images-containers-dockerfiles.md)                     | [Docker 2: the Compose stack](courses/docker/02-compose-volumes-networks-registries.md)        |
| Kubernetes                | [Kubernetes 2: a UI Job and the browser server](courses/kubernetes/02-jobs-config-storage-playwright.md) | [Kubernetes 1: the cluster](courses/kubernetes/01-clusters-pods-services.md)                   |
| Retrieval and agents      | [AI 2: the agent loop](courses/ai/02-rag-vector-stores-agents.md)                                        | [AI 2: vector stores](courses/ai/02-rag-vector-stores-agents.md)                               |
| Evaluation and guardrails | [AI 3: guardrails](courses/ai/03-evaluation-guardrails-hallucination.md)                                 | [AI 1: the provider interface](courses/ai/01-models-prompts-embeddings.md)                     |
| Kinds of testing          | [Testing types 2: chaos](courses/testing-types/02-performance-load-chaos.md)                             | [Testing types 1: the levels](courses/testing-types/01-functional-levels.md)                   |
| Reports and observability | [Reporting 2: a correlation id through Kafka](courses/reporting/02-logs-metrics-traces.md)               | [Reporting 1: reports and readers](courses/reporting/01-test-reports.md)                       |
| Mind maps for revision    | [The revision pack](revision.md)                                                                         |                                                                                                |

## Drawing your own

- Write the diagram as a fenced code block marked `mermaid`, next to the text it explains.
- Check it renders before you commit: GitHub's preview, or the docs site (`cd apps/documentation &&
pnpm dev`).
- Prefer `flowchart` for structure and `sequenceDiagram` for "who calls whom, in what order"; keep
  labels short, and put the detail in the text.
