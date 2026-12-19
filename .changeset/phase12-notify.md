---
'@aiqa/cli': minor
'@aiqa/integrations': minor
'@aiqa/shared': minor
---

`aiqa notify` sends the latest recorded run to Slack (Block Kit), Teams (an Adaptive Card) and e-mail
(nodemailer, the stack's Mailpit by default): what ran, the top five failures with the report's link,
and what changed since the run before. A dry run unless `--send`; channels that are not configured
are skipped, so forks and pull requests without the secrets send nothing.
