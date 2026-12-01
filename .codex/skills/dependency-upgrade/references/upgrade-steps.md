# Upgrade order

1. Release notes from the current to the target version: breaking changes and deprecations.
2. Search the repository for each affected API.
3. Change the version in the catalog (`pnpm-workspace.yaml`), not in each package.json.
4. `npx pnpm install`; the lockfile diff touches only this package's tree.
5. Fix usages; run type-check, lint, the affected suites, `pnpm security:licences`, `pnpm security:audit`.
   Playwright also needs `pnpm browsers` and the visual baselines in its Docker image.
