# Where schedules hide

- GitHub Actions: `on.schedule[].cron` (UTC).
- Azure DevOps: `schedules[].cron` (UTC); after changing it, "Sync schedules" in the UI.
- Jenkins: `triggers { cron('…') }` or `pollSCM` (the controller's time zone).
- Code: `setInterval`, `node-cron`, a queue's delayed jobs.
  Record the schedule with its time zone, what runs, and who hears about a failure.
