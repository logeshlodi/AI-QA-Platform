---
'@aiqa/ai-agents': minor
'@aiqa/cli': minor
---

Test case to automation, second step: `aiqa automate --generate` maps a test case onto the repository
(demo site, page objects, similar specs), has the generator write a spec with one `test.step` per step
and an assertion per expected result, and checks it before any run (review rules, demo sites only,
the step-to-assertion map, lint and type-check). The spec is kept in `.aiqa/automate/<id>/`; with AI
off, an outline is written instead.
