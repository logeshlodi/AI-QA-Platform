# Secrets management

The rule: **no secret is ever in a file in this repository**, not even an encrypted one. Every
secret lives in the secret store of the system that uses it and reaches the job as an environment
variable at run time.

## What counts as a secret here

| Secret                          | Used by                                   | Needed?                                                         |
| ------------------------------- | ----------------------------------------- | --------------------------------------------------------------- |
| `AGENT_API_KEY`                 | agents with an OpenAI-compatible provider | only if you use a hosted model                                  |
| `NVD_API_KEY`                   | the weekly OWASP Dependency-Check job     | optional; without it the NVD download is slow                   |
| `SONAR_TOKEN`                   | SonarCloud CI analysis                    | not used: automatic analysis needs no token                     |
| Keycloak and database passwords | the Docker and Kubernetes stacks          | local only: fixed dev values in the compose files, never reused |

The demo sites' test users (SauceDemo's `secret_sauce`, Restful-Booker's `password123`) are public
and published by those sites, so they sit in test data, allow-listed in `.gitleaks.toml`.

## Where each system keeps them

**GitHub Actions.** Settings › Secrets and variables › Actions. Read in a workflow as
`${{ secrets.NAME }}` and passed to a step through `env:`, never on a command line. Secrets are not
given to workflows started from forks. For cloud access, prefer OpenID Connect
(`permissions: id-token: write` and the cloud's federated identity) to a stored key: nothing to
rotate, and the token lives for one job.

**Azure DevOps.** Pipelines › Library › variable group, with each value marked secret, or linked to
an Azure Key Vault. A secret variable is not passed to scripts automatically: map it in `env:`.
Masked in logs.

**Jenkins.** Manage Jenkins › Credentials, then `withCredentials([string(credentialsId: '…',
variable: 'AGENT_API_KEY')]) { … }` around the steps that need it. Jenkins masks the value in the
console.

**Kubernetes.** A `Secret` created from the command line or a sealed/external secret controller,
mounted as environment variables; the Helm chart's `values.yaml` holds only names, never values.

**Your laptop.** A `.env` file (ignored by git) or your shell. `.env.example` lists the names with
no values.

## How a leak is caught

- **Push protection** (GitHub secret scanning) blocks a push that contains a known token format.
- **gitleaks** runs on every push and pull request over the full history (`security.yml`), with
  `.gitleaks.toml` for the known test values; it fails the job on a finding.
- **Semgrep** flags hard-coded credentials in code.
- **Review rules** block secrets in generated specs, and nothing secret is put into a prompt in the
  first place ([security and guardrails](security-and-guardrails.md) lists masking in prompts and
  logs as a known gap).

## If a secret leaks

1. Revoke or rotate it at the provider first. Removing it from git does not un-leak it.
2. Replace it in the secret store of each system above.
3. Remove it from the history only if the repository is private and nobody has cloned it; on a
   public repository assume it is copied.
4. Add a note to the incident log with when it leaked, how long it was live and what it reached.
