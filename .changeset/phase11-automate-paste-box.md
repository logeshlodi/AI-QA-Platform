---
'@aiqa/web': minor
'@aiqa/dashboard': patch
---

The web app's paste box (`/automate`): paste a test case in any format the CLI reads and it is shown
back step by step, with a file name to save it under and the `aiqa automate --generate --run` command
that takes it on. The page only reads; nothing is written on the server.
