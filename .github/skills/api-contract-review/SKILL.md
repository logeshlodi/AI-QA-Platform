---
name: api-contract-review
description: Review changes to API schemas, OpenAPI paths, zod contracts, clients and Pact files for breaking changes, missing validation and consumer impact.
---

# API contract review

Find what a change to an API's contract breaks, before its consumers do.

## Steps

1. List the contract files changed: zod schemas (`contract.ts`), OpenAPI blocks (`api.ts`), clients
   (`src/clients`), pacts (`packages/contract-tests`).
2. Classify each change:
   - **breaking**: removed or renamed field/path/enum value, new required request field, narrower
     type, changed status code or error shape;
   - **compatible**: new optional field, new endpoint, wider type, new enum value consumers ignore.
3. Find consumers: search clients, specs and `memories/repo/domain/endpoints.jsonl` for the path.
4. Check validation: every response body parsed with zod; every request validated by the service.
5. Run `pnpm test:contract` when pacts or provider code changed, and report the result.
