---
name: saga-extractor
description: 'Trace multi-step business flows across services and messages (Kafka, RabbitMQ, HTTP): steps, events, compensations, dead letters and the states an entity passes through.'
---

# Saga and event-flow extractor

Follow one business flow end to end, including how it fails.

## Steps

1. Start at the trigger (HTTP call or produced message). Find the producer and every consumer of each
   topic (`TOPICS` in config, `subscribe`/`consume` calls).
2. For each step: input message, decision, side effects (writes, calls), output message.
3. Failure paths: validation rejection, retries, dead-letter topic, compensation.
4. The entity's states and transitions become a `state-machine` record; each hop an `integration` record.
5. Draw it as a mermaid `sequenceDiagram` or `stateDiagram-v2`.
