# Tags and traceability

Every Playwright spec says how much it matters, who owns it and what kind of check it is, with tags
from one taxonomy (`packages/shared/src/tags.ts`). A unit test fails on a tag that is not in it, so a
typo cannot create a tag that no pipeline runs.

| Group | Tags                                                                                    | Used for                                            |
| ----- | --------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Level | `@smoke`, `@critical`, `@regression`                                                    | when it runs: every push, before a release, nightly |
| Team  | `@team-storefront`, `@team-orders`, `@team-platform`, `@team-mobile`                    | who owns it and is told when it fails               |
| Kind  | `@journey`, `@a11y`, `@visual`, `@ux`, `@contract`, `@auth`, `@security`, `@kafka`, ... | selective runs of one kind of check                 |

```ts
import { requirement } from '@aiqa/shared';

test.describe('Checkout', { tag: ['@journey', '@regression', '@team-storefront'] }, () => {
  test('a customer buys two products', { tag: '@critical', annotation: requirement('SHOP-3') }, async () => {
    // ...
  });
});
```

## Selective runs

```bash
pnpm test:smoke                          # @smoke, about a minute
pnpm test:critical                       # @critical: the paths that block a release
pnpm test:regression                     # @regression
pnpm test:ui -- --grep @team-orders      # one team's tests
pnpm test:ui -- --grep "@a11y|@visual"   # several kinds
pnpm test:ui -- --grep-invert @lab       # everything but the teaching labs
```

## Requirements and traceability

`requirements.json` lists what the tests trace back to (shop, order service, web app, mobile). A test
names the requirement it covers with `requirement('<id>')`, an annotation that shows in the HTML
report and Allure. `pnpm aiqa trace` prints each requirement with the specs that cover it;
`--strict` exits 1 when one has none. The unit tests fail on a requirement id that is not in the
catalogue, and on any requirement without a test.

What is enforced (`scripts/tests/tags.test.ts`): every tag is in the taxonomy, every requirement id is
in the catalogue, every `--grep` in a package script asks for a real tag, and every shop journey and
smoke spec has a level and an owning team.
