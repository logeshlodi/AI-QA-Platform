# Example

```mermaid
stateDiagram-v2
  [*] --> placed: POST /orders → orders.placed
  placed --> confirmed: SKU known and in stock → orders.confirmed
  placed --> rejected: unknown SKU → orders.rejected
  placed --> deadLetter: unparseable → orders.dlq
```
