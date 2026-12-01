# What counts as evidence

- **Implemented**: a line of service code that enforces the criterion (a check, a query, a status).
- **Tested**: a test whose assertion would fail if the criterion broke. A test that only visits the
  page, or asserts something nearby, does not count.
- **Both / implemented / tested / missing / unknown**: say which, with file and line (code) and the
  test's title and path. `tested` without code is suspicious: the test may assert a mock.
