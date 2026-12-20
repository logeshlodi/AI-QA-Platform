---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
'@aiqa/data-framework': minor
---

`aiqa agents sql <spec>` proposes the SELECT queries that check what a data test writes to Postgres:
the inserted row, the updated values, the deleted row gone, for every write the test makes in its own
SQL with values it knows; with a model on, also checks for writes it makes through the API. Anything
but one plain SELECT on a table of the schema is refused before it reaches a database, and
`runSqlCheck` runs a check in a read-only transaction that is always rolled back, with a statement
timeout. A new Postgres data spec shows the checks pass on the right writes and catch a planted wrong
one. New in `@aiqa/ai-agents`: `proposeSqlChecks`, `rulesSqlChecks`, `readOnlyProblem`,
`runSqlCheck`, `ddlOf` and the `sql` prompt.
