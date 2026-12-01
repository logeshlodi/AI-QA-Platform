# Example

- `packages/playwright-framework/tests/journeys/checkout.spec.ts:30` should — the spec builds a `fetch` call to `/api/orders` breaks "design-layering": every spec that needs an order will copy it. Add `createOrder()` to `OrderClient` and use the `orders` fixture.
