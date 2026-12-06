# One scenario, four tools

The same scenario in k6, JMeter, Gatling and Locust, for the learning track's comparison
(docs/load-testing.md, "Choosing a tool"): 5 orders a second for one minute (open model), each order
placed with POST /orders and polled with GET /orders/{id} until it is confirmed; the time from
placing to confirmed is the measure. All four run in Docker against the stack (`pnpm stack:up`):

    pnpm perf:compare            all four, one after the other, results in results/compare/
    pnpm perf:compare locust     one of k6 | jmeter | gatling | locust
