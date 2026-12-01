# Load test shapes

| Shape  | Question                                      | Executor                             |
| ------ | --------------------------------------------- | ------------------------------------ |
| smoke  | does it work under a trickle?                 | 1 VU, 1 minute                       |
| load   | does it meet its target at the expected rate? | constant-arrival-rate                |
| stress | where does it break?                          | ramping-arrival-rate, steps up       |
| spike  | does it survive a sudden burst?               | ramping-arrival-rate, x10 in seconds |
| soak   | does it hold for hours (leaks)?               | constant-arrival-rate, 1 hour+       |

Thresholds decide pass or fail: `http_req_duration` p(95), `http_req_failed` rate, `checks` rate.
Only our services: the order service and the web app. Never a public site.
