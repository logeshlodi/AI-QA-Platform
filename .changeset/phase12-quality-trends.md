---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
'@aiqa/web': minor
'@aiqa/dashboard': minor
---

Agent quality trends: `qualityTrends`, `qualityDrops` and `formatQualityTrend` read the judged nights
from the run history, and `aiqa agents quality-trend [--strict]` flags a fall of more than 0.5 since
the night before; the Jenkins and Azure DevOps nightlies mark the build unstable on one. The web app's
agents page charts each agent's judged score per night, and `TrendChart` takes a `gate` it draws as a
dashed line.
