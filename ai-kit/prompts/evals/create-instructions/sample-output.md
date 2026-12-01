```markdown
---
applyTo: 'packages/api-framework/src/clients/*graphql*.ts'
description: How GraphQL clients are written
---

## Mandatory
- Parse every `data` with a zod schema before returning it.
- On `errors`, throw an Error naming the operation.

## Forbidden
- Returning the raw response body.
```
