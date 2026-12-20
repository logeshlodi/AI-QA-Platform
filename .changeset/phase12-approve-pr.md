---
'@aiqa/cli': minor
'@aiqa/integrations': minor
---

`aiqa automate-approve <id> --pr --send` pushes the approved spec's branch and opens a pull request on github.com with the evidence pack as its body, using `GITHUB_TOKEN`. It is off by default, and `--pr` without `--send` is a dry run that changes nothing.
