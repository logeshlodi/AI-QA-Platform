# Example

```json
{
  "id": "ci.job.azure-nightly",
  "kind": "scheduled-job",
  "name": "Azure DevOps Windows nightly",
  "summary": "Full suite on the self-hosted Windows agent at 02:00 IST.",
  "service": "ci",
  "source": { "file": "azure-pipelines.yml", "line": 1 },
  "details": { "schedule": "30 20 * * * (UTC)", "notifies": "Azure DevOps email" },
  "updated": "2026-12-01"
}
```
