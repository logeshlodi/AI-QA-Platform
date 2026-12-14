---
'@aiqa/web': minor
'@aiqa/dashboard': minor
---

Add the orchestrated run page (Phase 11, Sprint A3): `/workflows` lists the runs `pnpm aiqa
orchestrate` keeps in `.aiqa/runs` (`AIQA_RUNS_DIR`), and `/workflows/<id>` shows each planned step
from requirement to release note with where it stands, its summary and duration, and the evidence
the steps wrote, as text. Read-only, checked with the engine's own state schema, and not in the main
navigation yet, so the page screenshots stay as they are.
