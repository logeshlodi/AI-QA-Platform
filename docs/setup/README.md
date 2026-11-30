# Set-up guides

Pick the row that matches what you want to do; each page assumes nothing beyond the one before it.

| You want to                                        | Install                                 | Read                                                 | Time       |
| -------------------------------------------------- | --------------------------------------- | ---------------------------------------------------- | ---------- |
| See it work once, on any computer                  | Node 24, Git                            | [Installation](installation.md)                      | 15 min     |
| Run every browser and API suite, and the reports   | the above                               | [Local set-up](local.md)                             | 30 min     |
| Run the data, messaging, contract and load suites  | the above, Docker Desktop               | [Docker](docker.md)                                  | 30 min     |
| Run the whole stack and the suites on Kubernetes   | the above, kind, kubectl, Helm          | [Kubernetes](kubernetes.md)                          | 45 min     |
| Run the pipelines on GitHub, Azure DevOps, Jenkins | the above, the CI system of your choice | [CI/CD](ci-cd.md)                                    | 1 hour     |
| Run it for a team, on shared infrastructure        | a Kubernetes cluster, a secret store    | [Enterprise deployment](../enterprise-deployment.md) | half a day |

The shortest route from a fresh clone to a green test is one command:

```bash
npx pnpm quickstart            # checks the machine, installs, downloads browsers, runs unit and smoke tests
npx pnpm quickstart --check    # only checks the machine and says what is missing
npx pnpm quickstart --stack    # also starts the Docker stack and runs the data suites
```

Stuck? [Troubleshooting](../troubleshooting.md) lists the errors people actually hit and their
fixes, and the [FAQ](../faq.md) answers the common questions.
