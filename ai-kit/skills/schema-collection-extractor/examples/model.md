# Example

```json
{
  "id": "order-service.model.orders",
  "kind": "data-model",
  "name": "orders table",
  "summary": "One row per order; status is confirmed or rejected.",
  "service": "order-service",
  "source": { "file": "apps/order-service/src/db.ts", "line": 12 },
  "details": {
    "fields": [{ "name": "status", "type": "text", "constraints": "CHECK in (confirmed, rejected)" }]
  },
  "updated": "2026-12-01"
}
```
