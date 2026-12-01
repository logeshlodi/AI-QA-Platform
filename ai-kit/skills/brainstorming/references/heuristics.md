# Test idea heuristics

A short, beginner-friendly list. Walk it top to bottom; skip a line only on purpose.

- **Users**: roles, permissions, a new user, a locked user, two users at once.
- **Inputs**: empty, minimum, maximum, just over, wrong type, special characters, other languages.
- **States**: first time, repeated, interrupted, expired, after a restart.
- **Flows**: happy path, each alternative, back button, refresh, deep link.
- **Errors**: invalid input, dependency down, slow response, partial failure, retries.
- **Time**: time zones, end of month, daylight saving, timeouts.
- **Data**: none, one, many, very many; duplicates; ordering.
- **Integration**: APIs, events (Kafka, RabbitMQ), database, third parties.
- **Security**: authentication, authorisation, injection, secrets in logs.
- **Accessibility**: keyboard only, screen reader names, contrast, focus.
- **Performance**: response time under load, memory over a long session.
- **Observability**: is there a log, metric or trace that would explain a failure?
