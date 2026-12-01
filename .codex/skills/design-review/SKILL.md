---
name: design-review
description: 'Review the structure of a change: responsibilities, coupling, layering (spec, flow, page object, client), duplication, error handling and testability, against the architecture docs.'
---

# Design review of a change

Judge whether the change puts things in the right place, using `docs/architecture.md` and
`docs/architecture/framework.md` as the reference.

## Checks

1. **Layering**: specs assert; flows compose pages; page objects hold locators and actions; clients
   hold HTTP; engines depend on interfaces, factories pick implementations. Code in the wrong layer is
   a finding.
2. **Duplication**: search for an existing helper, fixture or client before accepting a new one.
3. **Coupling**: a package importing another's internals (not its `src/index.ts`) is a finding.
4. **Errors**: boundaries validate with zod and fail with a message naming what and why; no swallowed errors.
5. **Testability**: logic with branches has a unit test; randomness and time are injectable.
6. **Set-up**: shared set-up is a fixture (created on demand, cleaned on failure), not `beforeEach`.

Each finding: `file:line — <what> breaks "design-<check>": <consequence>. <smallest fix>.`
