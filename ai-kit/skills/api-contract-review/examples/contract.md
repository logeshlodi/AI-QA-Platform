# Example

- `apps/order-service/src/contract.ts:14` must — `quantity` changed from `number` to `int().positive()` breaks "contract-narrowing": the web app sends `0` for "remove", which now returns 400. Accept `0` or add a DELETE path.
