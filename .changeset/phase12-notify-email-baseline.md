---
'@aiqa/web': patch
---

The run notification e-mail is checked end to end: a web test sends a fixed run through Mailpit and
compares the text and HTML it reads back with reviewed baselines.
