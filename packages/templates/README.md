# templates

Starter projects for `aiqa new project`: a standalone npm project with Playwright and TypeScript at
the versions this repository runs, following its patterns (locators by role, page objects behind
fixtures, no fixed waits).

| Kind   | What you get                                                                           |
| ------ | -------------------------------------------------------------------------------------- |
| `ui`   | `tests/ui`: SauceDemo sign-in and cart specs, two page objects, fixtures               |
| `api`  | `tests/api`: Restful-Booker read-only smoke checks of status codes and response shapes |
| `both` | Both suites as two Playwright projects (`ui`, `api`)                                   |

```bash
pnpm aiqa new project checkout-tests --kind both --dir ../checkout-tests
cd ../checkout-tests && npm install && npx playwright install chromium && npm test
```

The files live in `files/<layer>`: `base` (package.json, tsconfig, README, .gitignore) plus `ui` and/or
`api`; `playwright.config.ts` is generated for the kind. `{{name}}`-style placeholders are filled only
in `.tpl` files. CI generates each kind and runs its tests, so a template that breaks fails the build.

## `aiqa init`

`aiqa init <name>` asks a few questions and scaffolds from the same templates
(`src/init.ts`, `renderInit`). Every question is a flag too; with no terminal, a missing answer is an
error that names its flag, and `--yes` takes the defaults.

| Question                                   | Flag                                        | Default        |
| ------------------------------------------ | ------------------------------------------- | -------------- |
| What the tests check                       | `--type web\|api\|mobile\|mixed`            | `web`          |
| Where the web app is (web, mobile, mixed)  | `--ui-url <url>`                            | SauceDemo      |
| Where the API is (api, mixed)              | `--api-url <url>`                           | Restful-Booker |
| Which CI system runs them                  | `--ci github\|gitlab\|azure\|jenkins\|none` | `github`       |
| Whether the platform's agents read results | `--agents`, `--no-agents`                   | no             |

`mobile` is the UI suite on an emulated phone (Pixel 7 in Chromium), that is mobile web; native apps
use the platform's mobile framework. `mixed` is desktop, phone and API. With the agents on, the
project also writes Playwright's JSON report, its pipeline sets `AIQA_PRODUCT` to the project's name,
and a `.env.example` keeps the model off until `AI_ENABLED=true`. CI scaffolds each type with every
answer as a flag and runs its smoke tests.

```bash
pnpm aiqa init checkout-tests --type mixed --ci gitlab --agents --yes --dir ../checkout-tests
```
