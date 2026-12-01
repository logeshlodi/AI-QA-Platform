# Example

1. `get_order_status` (read-only) — looked up 14 times last week by hand (psql). Input `{ orderId }`, output `{ status, reason, updatedAt }`. Touches: read replica only.
