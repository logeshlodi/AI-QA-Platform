# WireMock stubs loaded at start-up

WireMock stands in for two neighbours of the order service: webhook receivers (stubbed per test by the
virtualisation specs) and the payment gateway, whose default answers live in `mappings/payments.json`
so the whole stack can take orders without a test setting anything up.

| Customer id                            | Authorisation answer         |
| -------------------------------------- | ---------------------------- |
| `00000000-0000-4000-8000-000000000051` | 51, insufficient funds       |
| `00000000-0000-4000-8000-000000000091` | 91, issuer unavailable       |
| anyone else                            | 00, approved, `auth-<order>` |

A void (`POST /payments/authorisations/{id}/void`) answers 204. Tests that need a slow, failing or
resetting gateway add a higher-priority stub (priority 1 or lower number) and remove it afterwards; the
order service reaches WireMock through Toxiproxy's `payments` proxy, so latency and cut links are added
there. These ids are test data, not real customers.
