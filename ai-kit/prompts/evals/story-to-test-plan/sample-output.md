# Test plan: SHOP-90 Apply a gift card at checkout

| Id | Scenario | Level | Priority | Criteria |
| --- | --- | --- | --- | --- |
| T1 | Given a $20 card and a $50 cart, when applied, then the total is $30 | api | P1 | AC1 |
| T2 | Given an expired card, when applied, then it is refused with "card expired" | api | P1 | AC2 |
| T3 | Given a card already applied, when applied again, then it is refused | api | P1 | AC3 |
| T4 | Given a valid card, when applied, then the new total and the card's remaining balance show | ui | P2 | AC1 |

Open questions
- When the balance is larger than the total, is the rest kept on the card (partial use)?
