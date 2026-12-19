---
'@aiqa/playwright-framework': patch
'@aiqa/reporting-engine': patch
---

The framework packages can be published to GitHub Packages (Phase 12, I4): `scripts/release/packages.mjs`
builds them as `@logeshlodi/*` and the release workflow publishes them on a version tag. Installed
from a registry, they keep `.aiqa/` in the project that runs the suites, and the history reporter
is found as compiled JavaScript.
