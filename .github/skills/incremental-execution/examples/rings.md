# Example

Changed: `packages/playwright-framework/src/pages/saucedemo/cart.page.ts`

1. `pnpm --filter @aiqa/playwright-framework exec playwright test tests/features/cart.spec.ts tests/journeys/checkout.spec.ts --project=chromium` — 38 s, pass
2. `pnpm test:smoke` — 2 min, pass
3. `pnpm test:ui` — 9 min, pass
4. `pnpm lint && pnpm typecheck && pnpm test:unit` — pass
