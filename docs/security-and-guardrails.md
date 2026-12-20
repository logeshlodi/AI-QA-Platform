# Security and AI guardrails

How the platform keeps its own AI features, agents and tools from doing harm, and what is not
covered yet. The application security tests (auth, TLS, ZAP, dependency scans) are described in the
[README's security section](../README.md#security); the [threat model](threat-model.md) lists the
threats this page answers.

## The principles

1. **Off by default, local when on.** AI does nothing until `AI_ENABLED=true`, and then talks to a
   model on the same machine through Ollama. No code, page or test data leaves the machine unless you
   point it at a hosted model yourself.
2. **Rules first.** Every agent answers from rules where it can; the model handles only what rules
   cannot place, and the answer says which it came from.
3. **Nothing from a model is used unchecked.** A healed element must be the only match and score above
   a threshold; a generated locator must exist in the page's own accessibility tree; generated data
   must pass its schema; a run summary with a number that is not in the facts, or missing a failed
   test, is thrown away for the template. A model that fails a check falls back to the rules.
4. **People decide changes.** Healing and agents write patches and suggestions, never commits to a
   shared branch; the one tool that changes data (quarantining a test) waits for an admin's approval.
5. **Measured, not assumed.** Each agent runs nightly against labelled cases with a pass mark, and a
   judge model scores its writing after proving it can tell a good sample from a poor one.

## Guardrails in place

| Risk                                                           | Guardrail                                                                                                                                                                                                                                                                         | Where                                                                                         |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Prompt injection from page text, error messages or test output | Content reaches the model wrapped in tags and labelled as data, not instructions; the agent's tools are read-only, so injected text cannot make it write                                                                                                                          | agent prompts in `packages/ai-agents/src`                                                     |
| An agent doing too much                                        | Each agent gets only its own tools and a tool-call budget (6 by default); over budget, the tool is not run and the model must answer                                                                                                                                              | `packages/ai-agents/src/runtime.ts`                                                           |
| Personal data or secrets reaching a hosted model               | Emails, phone numbers, Luhn-valid cards, mod-97-valid IBANs, JWTs, bearer tokens and API keys become placeholders such as `[card-1]` in prompts and tool results; on by default for a hosted model, off for local Ollama                                                          | `packages/ai-agents/src/guardrails/pii.ts`                                                    |
| Instructions hidden in page text, test output or tool results  | Seven rules flag text that looks like instructions (ignore your instructions, fake role turns, tool bait, exfiltration, hidden characters); the model is warned, the run log keeps the finding, and `injection: 'block'` refuses instead                                          | `packages/ai-agents/src/guardrails/injection.ts`                                              |
| A run that never ends                                          | A token budget per run (100,000 by default): once spent, the tools are taken away; with no answer, the run is refused                                                                                                                                                             | `packages/ai-agents/src/runtime.ts`                                                           |
| An agent stopping without saying why                           | One refusal type (`AgentRefusal`); every agent falls back to its rules and logs `refused (injection)` or `refused (token-budget)`                                                                                                                                                 | `packages/ai-agents/src/guardrails/refusal.ts`                                                |
| An unwanted write                                              | Writes need an approval from a platform admin (web chat); healing patches need a yes at the prompt                                                                                                                                                                                | ADR 0016, `aiqa agents heal-review`                                                           |
| Unsafe generated code                                          | A generated spec is linted, type-checked and run three times before it is offered; review rules block fixed waits, focused tests and secrets in specs                                                                                                                             | `packages/ai-agents/src/generator`, `review/rules.ts`                                         |
| Hallucinated facts                                             | Numbers, names and selectors in every model answer checked against everything the model was given (`src/grounding.ts`), counted in the run log and in each agent eval; the reporter, requirement agent, locator generator and healing throw unbacked answers away for their rules | every agent (counted); run reporter, requirement, locator generator, healing (rejected)       |
| No record of what happened                                     | Every agent run logged: input, tool calls, time, tokens, source                                                                                                                                                                                                                   | `.aiqa/agents/runs.jsonl`                                                                     |
| Not knowing which prompt gave an answer                        | Every system prompt has a version; a text changed without a version bump fails the unit tests; model runs log `prompt: triage@1`                                                                                                                                                  | `packages/ai-agents/src/prompt-versions.ts`, `tests/__snapshots__/prompts/versions.lock.json` |
| Over-trusting a judge                                          | The judge counts only if it scores a hand-written good sample above the gate and a poor one below it                                                                                                                                                                              | `packages/ai-agents/src/judge.ts`                                                             |

## Not covered yet

Said plainly, so nobody assumes otherwise:

- **Masking in the run log.** Prompts are masked before a hosted model sees them; the run log keeps
  the agent's input as it was, on the machine that ran it.
- **Cost budgets** in money: the token budget caps a run, but no price list turns tokens into cost.
- **Injection in other languages**, or written to slip past the rules. Detection is a flag, not a
  wall: read-only tools and approval for writes still stand behind it.
- **Unsafe shell commands** in agent tool use: no agent runs shell commands today; hooks that block
  them come with the AI engineering kit.

These are on the roadmap, in this order, before the platform supports hosted models.
