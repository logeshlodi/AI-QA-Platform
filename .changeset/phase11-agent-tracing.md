---
'@aiqa/ai-agents': minor
---

Agent tracing (Phase 11, Sprint A1): `inAgentSpan()` records an agent call, tool call or workflow
step as an OpenTelemetry span with the Gen AI conventions' `gen_ai.*` attributes and token usage,
nested under its parent. `startAgentTracing()` writes spans to `.aiqa/agents/spans.jsonl` and, when
`OTEL_EXPORTER_OTLP_ENDPOINT` is set, to that endpoint too (Jaeger in the stack, Tempo in the
cluster). Adds the OpenTelemetry API, SDK and OTLP exporter (Apache-2.0, already in the catalog for
the order service) to the package.
