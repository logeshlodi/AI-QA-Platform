# What usually helps

| Problem                         | First thing to try                                      |
| ------------------------------- | ------------------------------------------------------- |
| slow install                    | cache the store by lockfile hash                        |
| slow browsers                   | cache the browser folder; install one browser for smoke |
| fragile device or emulator      | snapshot boot, health check before tests                |
| everything runs on every change | run only what the change affects (test-impact.json)     |
| manual step                     | a script, then a pipeline step                          |
| unowned step                    | name an owner in CODEOWNERS or the runbook              |
