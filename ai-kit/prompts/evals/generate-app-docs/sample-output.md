# billing

## Endpoints
- `POST /charges`: charges an order (record billing.endpoint.post-charges).

## Rules
- An order over the limit is held for review instead of charged (billing.business-rule.hold-over-limit).

## Configuration
| Variable | Default | Meaning |
| --- | --- | --- |
| `LIMIT_CENTS` | 500000 | Orders above this are held |
