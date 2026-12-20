---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

The fast judge: `aiqa agents judge --fast` scores with thinking off and a shorter prompt
(`JUDGE_FAST_SYSTEM`, prompt `judge-fast@1`), records each eval's minutes, and ends with the run's time
against the 20-minute goal and the rubrics on which the judge kept its calibration
(`formatJudgeTiming`). The agents nightly can turn it on with `JUDGE_FAST`, off by default.
