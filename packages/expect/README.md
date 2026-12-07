# @aiqa/expect

Playwright matchers for the checks this platform makes again and again. Each retries like
Playwright's own (where there is something to wait for) and fails with what was expected and what was
there.

| Matcher                                | On              | Passes when                                                             |
| -------------------------------------- | --------------- | ----------------------------------------------------------------------- |
| `toShowToast(text)`                    | `Page`          | a `status` or `alert` live region shows the text                        |
| `toHaveTableRow({ Column: text })`     | table `Locator` | a row has those texts under those headers                               |
| `toBeDownloaded({ name, minBytes })`   | `Download`      | it finished, with that name and at least that size                      |
| `toMatchApiSchema(schema, { status })` | `APIResponse`   | 2xx (or the status given) and the JSON body parses with the zod schema  |
| `toPassAxe({ tags, exclude })`         | `Page`          | axe-core finds no violation at those WCAG levels (default 2.2 A and AA) |

```ts
import { expect } from '@aiqa/expect';
```

Combine with your own `test` (Playwright merges expects): `mergeExpects(expect, otherExpect)`.
Examples: `packages/playwright-framework/tests/features/custom-matchers.spec.ts`.
