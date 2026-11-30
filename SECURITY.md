# Security policy

## Reporting a problem

Please do not open a public issue for a security problem. Use GitHub's private reporting instead:
**Security → Report a vulnerability** on this repository. You will get an answer within seven days,
and credit in the fix's release notes if you want it.

Useful to include: what is affected (a package, a script, a workflow, the web app), how to reproduce
it, and what an attacker could do with it.

## What is in scope

- The platform's code: packages, apps, scripts, CI workflows and the Helm chart.
- Anything that could leak a secret, run code that should not run, or let an agent or a user do
  more than its role allows.

Out of scope: the public demo sites the suites test (report those to their owners), and the local
test credentials in `infrastructure/docker`, which exist only for the disposable test stack.

## How the repository protects itself

Dependency audits, OSV-Scanner and a licence allow-list run in CI on every push; the order service is
attacked by OWASP ZAP; the platform's own risks are listed in the [threat model](docs/threat-model.md)
and its AI safeguards in [security and guardrails](docs/security-and-guardrails.md).
