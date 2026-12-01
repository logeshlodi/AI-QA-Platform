# Common causes of flaky tests and their fixes

| Symptom                          | Likely cause                           | Fix                                                          |
| -------------------------------- | -------------------------------------- | ------------------------------------------------------------ |
| Passes alone, fails in the suite | shared data or order dependence        | per-test data; no reliance on other tests                    |
| Fails on CI, not locally         | slower machine: timing race            | wait for a named condition                                   |
| "strict mode violation"          | locator matches several elements       | narrow the locator (role + name, within a region)            |
| Fails at night                   | target site maintenance or rate limits | target health check skips; stub the dependency               |
| Fails after a release            | real change                            | locator-healing or a bug report                              |
| Timeout on navigation            | slow environment                       | raise that step's timeout with a comment, find the slow call |
