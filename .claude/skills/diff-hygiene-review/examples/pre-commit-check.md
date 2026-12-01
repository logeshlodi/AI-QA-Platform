# Example

Goal: "add a cart total check". Findings:

- `apps/web/tests/e2e/cart.spec.ts:12` must — `test.only` focuses the run: CI would run one test and pass. Remove `.only`.
- `packages/api-framework/src/clients/booking.client.ts:40` must — a token `ghp_…[masked]` is in the code. Move it to `process.env.GITHUB_TOKEN` and rotate it.
- `README.md` should — 40 lines reformatted that the goal does not touch. Revert them to keep the diff reviewable.
