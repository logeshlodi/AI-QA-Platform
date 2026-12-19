---
'@aiqa/integrations': patch
---

The wiki clone keeps its pages as committed (LF) on Windows too, where Git's `core.autocrlf=true` turned them into CRLF and failed the wiki test on Jenkins and Azure DevOps.
