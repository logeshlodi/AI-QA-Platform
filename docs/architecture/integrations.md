# Architecture: integrations and delivery

How the platform reaches the services a team already uses (trackers, test-management tools, chat,
mail, GitHub) and how it is delivered to another team. The design and what was rejected are in
[ADR 0022](../adr/0022-integrations-dry-run-first.md) and, for hosted models,
[ADR 0023](../adr/0023-hosted-providers-behind-the-switch.md); the guide is
[learning 16](../learning/16-integrations-and-delivery.md). The rule under all of it: nothing leaves
the machine unless it is configured, and nothing is written somewhere else unless the command says
`--send`.

## Who calls what

```mermaid
flowchart LR
  subgraph Callers
    BUG[Bug agent: aiqa agents bug --file] --> TR
    AUTO[aiqa automate SHOP-12] --> TR
    RES[aiqa results publish] --> TM
    NOTE[aiqa notify] --> NT
    SYNC[aiqa rag sync] --> KN
    APPROVE[aiqa automate-approve --pr] --> GH
  end
  subgraph Integrations["@aiqa/integrations"]
    TR[TrackerAdapter: Jira, Azure Boards]
    TM[TestManagementAdapter: TestRail, Xray, Zephyr Scale]
    NT[Notifiers: Slack, Teams, e-mail]
    KN[Knowledge: Jira, Confluence, GitHub Wiki]
    GH[GitHubPulls]
    TR & TM & NT & KN & GH --> CL[IntegrationClient]
  end
  CL --> HOST{Host in the settings?}
  HOST -- no --> REF[Refused, nothing sent or printed]
  HOST -- yes --> W{A write without --send?}
  W -- yes --> DRY[Dry run: the request, secrets masked]
  W -- no --> SEND[HTTPS request, redirects not followed]
  SEND --> Z{Answer matches its zod schema?}
  Z -- no --> ERR[Error naming the service and the field]
  Z -- yes --> OK[Typed result]
```

The Wiki is a git repository, so it is read with a shallow clone rather than through the client; the
clone takes only `https://` or a local folder, never another git transport.

## What comes back, and what goes out

| Direction | What                                | How it is kept safe                                                                |
| --------- | ----------------------------------- | ---------------------------------------------------------------------------------- |
| In        | Stories, comments, Confluence pages | Marked untrusted; reach a model as quoted data; injection patterns flagged         |
| Out       | Bug text, comments                  | Escaped into Atlassian Document Format or HTML (`textToAdf`, `textToHtml`)         |
| Out       | Evidence: trace, screenshot, report | Attached by the adapter after the bug exists; personal data masked in the report   |
| Out       | Notifications                       | Built once from the run, rendered per channel, escaped for each format             |
| Out       | A pull request on approval          | github.com only, `GITHUB_TOKEN`, a dry run without `--send`, off by default        |
| Out       | Prompts to a hosted model           | Only when `AGENT_PROVIDER` names it and its key is set; personal data masked first |

## How it is tested

```mermaid
flowchart LR
  T[Adapter test] --> RP[Replay server on localhost]
  RP --> REC[(recordings/: vendor's published examples)]
  REC -- matching request --> ANSWER[Recorded answer]
  REC -- no match --> FAIL[Test fails]
  HAND[Once, by hand] --> REAL[Real account] --> STATUS[docs/STATUS.md]
```

CI never calls a vendor: every adapter test runs against the replay server, and a request no
recording matches fails the test. A hand run against a real account is the check that the recordings
still describe the vendor.

## Delivery

| What                    | Where                                                         | Kept honest by                                                                   |
| ----------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Images                  | GHCR: the order service and the web app                       | cosign signature by digest, a signed SBOM attestation (`docs/releasing.md`)      |
| Packages                | GitHub Packages: the framework and what it depends on         | A consumer project installs them on every pull request                           |
| Pipelines               | GitHub Actions, Jenkins, Azure DevOps, GitLab                 | Thin YAML over the same scripts                                                  |
| Previews                | A short-lived Kubernetes stack per pull request that needs it | Replaced by a newer push                                                         |
| New projects            | `aiqa init`                                                   | Answers checked before anything is written                                       |
| The editor              | The VS Code extension                                         | Heals proposed through the MCP server, applied only on a person's yes            |
| The agents for any tool | The MCP server's agent tools                                  | A dry run unless the caller passes `approve: true`; writes inside the repository |
