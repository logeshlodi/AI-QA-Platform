# Order service problems

The order service answers errors as problem details (RFC 9457) when a client sends
`Accept: application/problem+json`, and as `{ "error": "..." }` otherwise. Each problem's `type` is a
link to its section here; `detail` says what went wrong with this request, and `instance` is the path
it was made to. Both shapes carry `error`, so a client written for the older one keeps working.

```json
{
  "type": "https://github.com/logeshlodi/AI-QA-Platform/blob/main/docs/api-problems.md#not-found",
  "title": "Not Found",
  "status": 404,
  "detail": "order not found",
  "instance": "/orders/0b6f4a50-6a39-4a8e-9a39-3a8b5f1f3c11",
  "error": "order not found"
}
```

## Bad Request

The request is not one the service can act on: a body that is not JSON or not a valid order or
product, a `limit` out of range, a cursor the service did not write, a webhook URL on a host it may
not call, or an API version it does not have. `detail` names the problem. Fix the request; sending
it again unchanged gets the same answer.

## Unauthorized

No bearer token, or one that is not an access token for this service: expired, altered, for another
audience, unsigned, or a refresh or ID token. The `WWW-Authenticate` header carries the same reason.

## Forbidden

A valid access token without the `catalog-admin` role.

## Not Found

No order, webhook or route at that path, or webhooks are turned off on this service.

## Conflict

The service already holds as many webhooks as it keeps. Delete one first.

## Payload Too Large

The body is over 64 KB.

## Too Many Requests

This `x-client-id` has used its quota for the window. `Retry-After` says how many seconds to wait;
the `RateLimit-*` headers on every answer show the quota as it is used.

## Internal Server Error

A fault in the service. The log line with the same request id (`x-request-id`) has the cause.

## Service Unavailable

The service is starting, or a dependency (Postgres, MongoDB, Kafka) is down for a moment. Try again
after `Retry-After` seconds; an order refused this way was not taken.
