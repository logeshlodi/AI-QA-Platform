# A consumer of the AI-QA Platform packages

What another team's test project looks like when it uses the platform's framework packages from
GitHub Packages instead of living in the monorepo: one UI test with the Playwright framework's
fixtures and page objects, and one API test with the API framework's client and schema check.

The monorepo's CI runs this folder against packages built from the commit under test
(`node scripts/release/packages.mjs pack`, then `consumer`), so a change that breaks the published
packages fails there before it is released. Copied into a repository of its own, its workflow
installs the released versions from GitHub Packages:

1. Create the repository and copy this folder's contents into it.
2. Give it read access to the packages: in each package's settings on GitHub, under "Manage Actions
   access", add the repository; or store a token with `read:packages` as the `PACKAGES_TOKEN` secret.
3. Push. The workflow installs the packages and runs `npx playwright test`.

The framework's page objects find SauceDemo's elements by its `data-test` attribute, so the
Playwright config sets `testIdAttribute: 'data-test'`, as the monorepo's own config does.

To run it on your machine, set `NODE_AUTH_TOKEN` to a token with `read:packages`, then:

```bash
npm install
npx playwright install chromium
npx playwright test
```
