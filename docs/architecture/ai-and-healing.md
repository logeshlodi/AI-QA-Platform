# Architecture: AI, agents and self-healing

How the AI layer decides, how a lost element is healed or refused, and how the agents talk to each
other and to people. The one rule under all of it: nothing a model returns is used until something
that is not a model has checked it.

## AI flow: rules first, the model second, a check always

```mermaid
flowchart LR
  IN[A question: a failure, a page, a run] --> RULES[Rules decide what they can]
  RULES -- decided --> OUT[Answer, with source: rules]
  RULES -- open --> M{A model set?}
  M -- no --> FB[Fallback: rules or a template]
  M -- yes --> CALL[Model call: own tools only, a few calls at most]
  CALL --> V[Check the answer: schema, numbers in the input, names, selectors on the page]
  V -- passes --> OUT2[Answer, with source: model]
  V -- fails --> FB
  FB --> OUT3[Answer, with source: rules and why the model was not used]
  OUT & OUT2 & OUT3 --> LOG[Run log: input, tools, time, tokens, source]
```

Every agent follows this shape ([ADR 0014](../adr/0014-agents-rules-first-on-the-ai-sdk.md)). Each
is measured nightly on labelled cases, and its writing is scored by a judge model that must first
tell a good sample from a poor one.

## Self-healing flow

```mermaid
flowchart TB
  L[Page object asks for an element] --> F{Found?}
  F -- yes --> FP[Save its fingerprint: role, name, text, attributes, position] --> USE[Use it]
  F -- no --> MODE{HEAL_MODE}
  MODE -- off --> FAIL[Fail as normal]
  MODE -- suggest or runtime --> HAS{Fingerprint stored?}
  HAS -- no --> FAIL
  HAS -- yes --> PROBE[Describe up to 400 elements on the page]
  PROBE --> STRAT[Four rule strategies propose candidates: test id, role and name, text, attributes]
  STRAT --> SCORE[Score each against the fingerprint]
  SCORE --> DEC{Best above HEAL_THRESHOLD and clearly ahead of the runner-up?}
  DEC -- ambiguous, with a tie-breaker --> TB[Model tie-breaker] --> DEC2{Unambiguous now?}
  DEC2 -- no --> REFUSE
  DEC2 -- yes --> HEALED
  DEC -- no --> REFUSE[Refuse: report the top candidates]
  DEC -- yes --> HEALED[Healed]
  HEALED & REFUSE --> AUDIT[Audit event and a heal report attached to the test]
  HEALED --> RT{runtime mode?}
  RT -- yes --> CONT[The test continues with the healed element]
  RT -- no --> ERR[The test fails with the suggested fix]
  REFUSE --> ERR
  AUDIT --> REVIEW[aiqa agents heal-review: a patch a person accepts, on a local heal branch]
```

The engine never returns a guess: one clear winner or a refusal with what it saw. Code only changes
through a patch a person accepts; no agent pushes or merges.

## Supervisor and sub-agents

`supervise()` (`packages/ai-agents/src/supervisor.ts`) lets one agent hand parts of a task to
others. Each sub-agent names the hand-off contract it accepts and the one it gives back
(`packages/ai-agents/src/handoffs.ts`); both are checked at the boundary, so bad
input is refused before the sub-agent runs and bad output is refused before the supervisor sees it.
Refusals and failures come back to the supervisor as results it can act on, not as exceptions. The
whole task shares one budget (8 hand-offs and 100,000 tokens by default), each sub-agent is told
what is left when it starts, and tokens spent on a refused answer still count.

## Agent communication

```mermaid
sequenceDiagram
  autonumber
  participant User as Person (CLI, web chat, MCP client)
  participant RT as Agent runtime
  participant Ag as Agent
  participant Tools as Tools (run history, heal audit, test data, axe, OpenAPI)
  participant Adm as Platform admin
  participant Log as Run log (.aiqa/agents)
  User->>RT: ask (triage the last run, plan this page, ...)
  RT->>Ag: start with its own tools and a tool budget
  Ag->>Tools: read what it needs
  Tools-->>Ag: data
  opt a tool that writes (quarantine a test)
    Ag->>RT: request
    RT->>Adm: approve or decline
    Adm-->>RT: decision
  end
  Ag-->>RT: answer and its source
  RT->>Log: input, tool calls, time, tokens, source
  RT-->>User: answer
```

The MCP server offers the same read-only tools to any MCP client, and the web app's chat calls them
in process ([ADR 0016](../adr/0016-chat-over-mcp-with-approval-and-a-stub-model.md)).
