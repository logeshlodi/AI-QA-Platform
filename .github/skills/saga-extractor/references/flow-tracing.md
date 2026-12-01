# Tracing a flow

Start at the trigger (an HTTP call or a produced message). For each topic, find every producer and
consumer. For each step: the input, the decision, the side effects, the output. Then the failure
paths: validation rejection, retries, dead letters, compensations. The entity's states become one
`state-machine` record; each hop between services an `integration` record.
