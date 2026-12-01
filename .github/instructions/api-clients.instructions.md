---
applyTo: packages/{api-framework,contract-tests,ai-agents}/src/**/*.ts
description: Rules for API clients, contract tests and HTTP code
---
<!-- Generated from ai-kit/instructions/api-clients.instructions.md by pnpm ai-kit:sync. Edit the source, not this file. -->

# API clients and HTTP code

## Mandatory

- One client class per service (`src/clients/<service>.client.ts`), built on Playwright's
  `APIRequestContext`, with one method per operation named for it (`createBooking`, `getOrder`).
- Validate every response body with a zod schema before returning it; return typed data, not `any`.
- Base URL, credentials and timeouts from config/env; never literals.
- Errors say the operation, the status and the body's first lines: `createBooking → 400: {…}`.
- Contract tests describe the consumer's expectations (Pact) and are verified against the provider.

## Forbidden

- Assertions inside clients (specs assert); retrying non-idempotent calls (POST) blindly.
- Logging tokens, cookies or full request bodies with personal data.
- Calling a public demo API in a loop or under load.

## Error-message template

`<Client>.<method> (<file>:<line>) — <what> breaks "<rule>": <consequence>. <fix>.`
