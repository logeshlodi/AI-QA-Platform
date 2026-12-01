# From a changed file to the tests that can catch it

| Changed                              | Run first                                 |
| ------------------------------------ | ----------------------------------------- |
| a spec                               | that spec, one browser                    |
| a page object, component or flow     | the specs that import it (search imports) |
| a fixture                            | every spec of that package                |
| package source with unit tests       | `pnpm test:unit -- packages/<pkg>`        |
| config (playwright.config, tsconfig) | the package suite                         |
| `test-impact.json` areas             | the suites it maps                        |

Then widen: `@smoke`, the package suite, then what CI runs (`pnpm lint`, `pnpm typecheck`, `pnpm test:unit`).
