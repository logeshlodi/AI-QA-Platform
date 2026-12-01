# Plan: apply one discount code

| ID  | Given / When / Then              | AC  | Level | P   | Data                  | Extends                                   |
| --- | -------------------------------- | --- | ----- | --- | --------------------- | ----------------------------------------- |
| T1  | valid code → total drops by 10 % | AC1 | API   | P1  | code SAVE10, cart €50 | packages/api-framework/tests/cart.spec.ts |
| T2  | expired code → "expired" message | AC2 | API   | P1  | code OLD5 (expired)   | —                                         |
| T3  | error is announced and focused   | AC2 | UI    | P2  | as T2                 | apps/web/tests/e2e/cart.spec.ts           |

Gaps: none. Questions: may codes stack?
