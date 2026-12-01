# What should not be committed

| Leftover                                 | Why it hurts                                     | Where it hides                        |
| ---------------------------------------- | ------------------------------------------------ | ------------------------------------- |
| `test.only`, `describe.only`             | CI runs one test and reports green               | specs                                 |
| `page.pause()`, `debugger`               | a CI run hangs until its timeout                 | specs, page objects                   |
| `console.log`                            | noise in every report; may print data            | anywhere                              |
| tokens, keys, passwords                  | leaked for good once pushed (history keeps them) | config, specs, `.env` copies          |
| absolute paths (`C:\Users\…`, `/home/…`) | break on every other machine                     | scripts, configs                      |
| generated files without their source     | the next generation silently undoes them         | `.github/**`, `.claude/**`, lockfiles |
| reports, traces, `review-output/`        | megabytes of noise in the history                | anywhere                              |

A secret found in a diff is reported with its value masked, and the fix includes rotating it.
