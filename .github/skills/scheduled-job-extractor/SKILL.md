---
name: scheduled-job-extractor
description: Find scheduled and recurring work (cron, timers, CI schedules, nightly pipelines) and record what runs, when, what it touches and how to tell it failed.
---

# Scheduled job extractor

Scheduled work fails quietly. Record it so someone notices.

## Steps

1. Search for schedules: `schedule:`/`cron:` in `.github/workflows`, `schedules:` in
   `azure-pipelines.yml`, `cron(` / `triggers { cron` in Jenkinsfiles, `setInterval`/`node-cron` in code.
2. For each: name, schedule (with time zone), what it runs, inputs, outputs (reports, artifacts),
   where its result shows, and who is told when it fails.
3. Write `scheduled-job` records; flag jobs with no failure notification as a gap.
