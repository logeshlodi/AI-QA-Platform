# Security

Chapter-template: v1

## About this chapter

- **Read time:** 45 minutes
- **Difficulty:** Intermediate to advanced
- **Prerequisites:** [API testing](04-api-testing.md) and
  [Testing types 3](courses/testing-types/03-accessibility-security-visual-mobile.md)
- **Learning objectives:** by the end you can
  - tell 401 from 403, and test both;
  - list what a token check must refuse;
  - explain what a scanner finds that functional tests miss.

This guide shows how to test sign-in and permissions properly, how to keep dependencies honest,
and how a scanner finds [bugs](glossary.md#bug) that functional tests miss. [ADRs](glossary.md#adr)
[0012](../adr/0012-oauth-keycloak-for-product-writes.md) and
[0013](../adr/0013-security-gates-in-ci.md) have the reasons.

## OAuth 2.0 and JWTs

The Docker stack includes Keycloak with a test realm (`infrastructure/docker/keycloak/`). Changing a
product needs a bearer token for the order service with the `catalog-admin` role.

| What the service must do                                                                      | Spec that proves it                               |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| No token: 401 with a bare `WWW-Authenticate` challenge                                        | `data-framework/tests/http/auth.spec.ts`          |
| Valid token without the role: **403**, not 401                                                | same                                              |
| A token for another [API](glossary.md#api) (wrong audience): 401                              | same                                              |
| An expired token: 401                                                                         | same: a client whose tokens live for 2 seconds    |
| Claims edited after signing: 401                                                              | same, and `apps/order-service/tests/auth.test.ts` |
| An unsigned token (`alg: none`): 401                                                          | same                                              |
| Signed as a shared-secret token, with the public key as the secret (algorithm confusion): 401 | `auth.test.ts`                                    |

401 means "I don't know who you are"; 403 means "I know, and you may not". Mixing them up is a common
bug and a common interview question. Lab 08 hands you a token check that trusts too much.

## Dependencies

- `pnpm security:licences`: every dependency's licence against an open-source allow-list. On its first
  run it found a source-available package pulled in by Lighthouse, now a named exception with the reason.
- `pnpm security:audit` and `pnpm security:osv`: known vulnerabilities. Accepted findings live in
  `osv-scanner.toml` with a reason and an expiry date, so they get looked at again.

## Dynamic scanning (DAST)

`pnpm security:zap` runs the API scan of [OWASP](glossary.md#owasp)'s Zed Attack Proxy (ZAP) against the order service only, driven by its OpenAPI
document and logged in with a Keycloak token. Injection-class rules fail the run.

Its first runs found three real bugs, all now covered by `http/limits.spec.ts`:

1. A price too big for the database column gave a 500 that showed the database's error message.
2. The same value sent through Kafka stopped the service on that message, again on every restart: one
   anonymous request could halt order processing.
3. A null character (code 0) in a product name did the same.

Functional tests missed them because nobody thought to send 2,147,483,648 or a null character. That is what
scanners and fuzzing are for: inputs nobody imagines.

## Concept: checking a token

### What it is

A [JSON Web Token](glossary.md#jwt) (JWT) is a signed note that says who the caller is and what they may do. A
service must check the signature, the issuer, the audience, the expiry and the role before it
believes the note.

### Why we need it

A token travels through the caller's hands, so the caller can change it. Each check that a service
skips is a door. Most of these doors look closed in a test that only uses good tokens.

### Simple explanation

Two questions, in this order. Who are you? If the answer is not proven, reply 401. Are you
allowed? If not, reply 403.

```ts
test('a valid token without the role is refused', async () => {
  const answer = await updateProduct(tokenWithoutRole);
  expect(answer.status()).toBe(403);
});
```

The helper names are a sketch. The real spec is linked below.

### Analogy

A concert ticket. Staff check that it is genuine, that it is for tonight, for this hall, and for
the seat you want. A real ticket for another hall does not let you in. The comparison stops at
copies: a stolen token works for the thief until it expires.

### Diagram

```mermaid
flowchart TD
  T[Request with a token] --> S{Signature valid?}
  S -->|no| U[401]
  S -->|yes| A{Right issuer and audience, not expired?}
  A -->|no| U
  A -->|yes| R{Has the role?}
  R -->|no| F[403]
  R -->|yes| O[Do the work]
```

### Real-world example

A hotel key card opens your room for your dates. It does not open the room next door, and it stops
at noon on the last day. Each of those is a check that somebody must test.

### Enterprise and production example

Companies with many services issue tokens from one place and check them in each service. The
audience check then matters most, since a token for the newsletter must not work in payments.

### In this repository

- [`auth.spec.ts`](../../packages/data-framework/tests/http/auth.spec.ts) covers the missing role, the wrong
  audience, expiry and edited claims.
- [`auth.test.ts`](../../apps/order-service/tests/auth.test.ts) covers the unsigned token and the
  confused algorithm.
- [Lab 08](../../packages/examples/labs/08-jwt-trust) gives you a check that trusts too much.

### When to use it and when not to

- Use every refusal case for every protected address.
- Use a real identity provider in the test stack, so expiry and keys behave as they do live.
- Do not use your own signing code; use a library that is well known and kept up to date.

### Advantages and disadvantages

| Advantages                     | Disadvantages                       |
| ------------------------------ | ----------------------------------- |
| No session store is needed     | A token cannot easily be taken back |
| Any service can check it alone | Every service must check it fully   |

### Common mistakes

1. Testing only "no token" and "good token". The bugs are between them.
2. Reading the claims before checking the signature.
3. Accepting the algorithm that the token itself names.

### Best practices

- Keep a table of refusals and one test for each row.
- Use a client whose tokens live for seconds, instead of waiting.
- Never print a token in a log or a report.

### Production recommendations

Accept a fixed list of algorithms. Keep tokens short-lived, change signing keys on a schedule, and
alert when refusals suddenly rise.

### Told three ways

- **To a junior engineer:** check that the note is real, meant for you, still valid, and allows
  this action.
- **To a senior engineer:** pin algorithms, verify issuer, audience and expiry before
  authorisation, and prove each refusal with a test.
- **In an interview:** "401 means I do not know who you are; 403 means I know, and you may not. I
  test every refusal: wrong audience, expired, edited claims, unsigned, and the confused
  algorithm. In this [repository](glossary.md#repository) they run against a real Keycloak."

### Questions

- **Interview:** What is the `alg: none` attack?
  <details><summary>Answer</summary>The attacker sends an unsigned token that says it needs no signature. A careless check accepts it.</details>
- **Coding:** List four tokens you would create to test one protected address.
  <details><summary>Answer</summary>One without the role, one for another audience, one expired, and one with a claim changed after signing.</details>
- **Scenario:** A user of service A can call service B with the same token. Which check is missing?
  <details><summary>Answer</summary>The audience check in service B.</details>

## Concept: scanning dependencies and running services

### What it is

Dependency scanning compares the packages you use with lists of known weaknesses and licences.
Dynamic scanning sends hostile requests to your running service and watches how it reacts.

### Why we need it

Most of the code you ship was written by someone else. And your own tests contain only the inputs
you thought of. Scanners cover both gaps.

### Simple explanation

The first kind reads your lock file. The second acts like a rude visitor: huge numbers, odd
characters, half-finished requests. You read what it found, fix it, and add an ordinary test so
that it cannot come back.

### Analogy

A food label and a stress test for a bridge. One tells you what is inside; the other tells you
what happens under weight. The comparison stops at certainty: a clean scan means nothing known was
found, not that nothing is there.

### Diagram

```mermaid
flowchart LR
  L[Lock file] --> D[Known weaknesses and licences]
  R[Running service] --> Z[Hostile requests]
  D --> T[Findings]
  Z --> T
  T --> F[Fix and add a test]
  T --> A[Accept, with a reason and an end date]
```

### Real-world example

Imagine a small shop whose own code is careful. A library it uses to read images has a known hole.
Nobody looked, because nobody wrote that library.

### Enterprise and production example

Larger companies keep a list of every component in every release. When a new weakness is
announced, they can say within minutes which products contain it.

### In this repository

- `pnpm security:licences` checks every licence against an allowed list.
- [`osv-scanner.toml`](../../osv-scanner.toml) lists accepted findings, each with a reason and an
  end date.
- [`limits.spec.ts`](../../packages/data-framework/tests/http/limits.spec.ts) keeps the three bugs that the first
  scans found from returning.

### When to use it and when not to

- Use dependency scans on every change and on a schedule, since the lists grow daily.
- Use dynamic scans against your own service in a test stack.
- Do not use a scanner against a site you do not own.
- Do not use a clean scan as proof that sign-in is right; that needs the tests above.

### Advantages and disadvantages

| Advantages                    | Disadvantages                         |
| ----------------------------- | ------------------------------------- |
| Finds inputs nobody imagined  | False alarms take time to judge       |
| Covers code you did not write | Knows only weaknesses that are listed |

### Common mistakes

1. Accepting a finding with no end date. Nobody looks at it again.
2. Scanning only before a release, when a fix is most expensive.
3. Fixing the finding without adding a test.

### Best practices

- Turn each real finding into an ordinary test.
- Give the scanner the API document and a sign-in, or it only sees the front door.
- Upgrade often, in small steps.

### Production recommendations

Fail the build on new serious findings, and allow named exceptions that expire. Decide in advance
who answers when one appears overnight.

### Told three ways

- **To a junior engineer:** one tool checks what you use, the other tries to break what you built.
- **To a senior engineer:** combine composition analysis with authenticated dynamic scans, and
  convert findings into regression tests.
- **In an interview:** "I scan dependencies in [CI](glossary.md#ci) and run the ZAP scanner against our own service
  with its API document and a token. The first runs found three real bugs, such as a price too
  large for the database column. Each is now an ordinary spec."

### Questions

- **Interview:** Why did functional tests miss a price of 2,147,483,648?
  <details><summary>Answer</summary>Nobody thought of sending it. Scanners and fuzzers try the edges by habit.</details>
- **Coding:** What must an accepted finding contain?
  <details><summary>Answer</summary>The id of the finding, the reason it is safe here, and a date when it must be reviewed.</details>
- **Scenario:** A scan is suddenly red and nobody changed the code. Why?
  <details><summary>Answer</summary>A new weakness was published for a package you already use. Upgrade it, or accept it with a reason and an end date.</details>

## Exercises

1. Say 401 or 403 for each: no token, an expired token, a good token without the role.
2. Find one accepted finding and judge whether its reason still holds.
3. Write three hostile values for a quantity field.

## Hands-on lab

Run the dependency checks, then the scan against your own stack. A correct result: no unexpected
finding, and a report in `.aiqa/zap/`.

```bash
npx pnpm security                                  # licences, audit, OSV-Scanner
npx pnpm stack:up && npx pnpm security:zap         # reports in .aiqa/zap/
```

The admin console of the test realm is http://localhost:8180 (admin / admin): look at a client, its
roles, and decode one of its tokens at a JWT decoder you run locally.

The admin page of the test realm is http://localhost:8180, with the local test sign-in admin /
admin. Look at a client and its roles, and decode one of its tokens with a tool that runs on your
own machine.

## Mini project

Choose one protected address of the order service. Write a table of every way a call can be
refused. Fill the gaps in the specs, and say which rows needed no new test.

## Quiz

`pnpm aiqa quiz --topic security` asks more questions on this subject. Three to start with:

1. What does 403 mean? <details><summary>Answer</summary>I know who you are, and you may not do this.</details>
2. Why test the audience? <details><summary>Answer</summary>A token for another service must not work here.</details>
3. What do you add after fixing a scanner's finding? <details><summary>Answer</summary>An ordinary test, so it cannot return.</details>

## Flashcards

| Front        | Back                                  |
| ------------ | ------------------------------------- |
| 401          | Not proven who you are                |
| 403          | Known, but not allowed                |
| Audience     | The service a token is meant for      |
| Dynamic scan | Hostile requests to a running service |

## Summary

Prove identity first, then permission, and test every refusal. Scan what you use and what you run.
Turn each finding into a test, and let exceptions expire.

## Revision

In a week, write the table of token refusals from memory and compare it with the one in this
guide.

## See also

- [Lab 08](../../packages/examples/labs/08-jwt-trust), a token check that trusts too much.
- [Testing AI features](13-testing-ai-features.md), for hostile text aimed at a model.
- Next: [CI, observability and Kubernetes](10-ci-and-platform.md).
