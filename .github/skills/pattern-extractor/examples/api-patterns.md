# Example entry

## client-per-service

When: calling any HTTP service from tests.
Canonical: `packages/api-framework/src/clients/booking.client.ts:1`.
Skeleton: class with `constructor(private request: APIRequestContext)`, one async method per operation, zod-parsed return.
