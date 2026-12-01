Similar spec: `tests/features/login.spec.ts`.

```ts
import { test, expect } from '../../src/fixtures';
import { lockedOutUser } from '../../src/data/users';

test('a locked-out user is refused with a reason @regression', async ({ loginPage }) => {
  await loginPage.open();
  await loginPage.signIn(lockedOutUser);
  await expect(loginPage.error).toHaveText(/locked out/);
});
```

Ran `pnpm --filter @aiqa/playwright-framework exec playwright test tests/features/login.spec.ts --project=chromium`: 1 passed.
