---
'@aiqa/ai-agents': minor
---

Workflow runs are traced (Phase 11, Sprint A1): each run is one trace, with the run as the root
`invoke_agent workflow` span and a child span per step, carrying the run id, the step id and whether
the step is risky. A failed step is an error span; the run's span records how the run ended. A
resumed run is a new trace with the same run id. `WorkflowOptions.tracer` picks the tracer; without
tracing started the spans are no-ops.
