# AI 3: evaluation, guardrails and hallucination

Chapter-template: v1

## About this chapter

- **Read time:** 40 minutes
- **Difficulty:** Advanced
- **Prerequisites:** [RAG, vector stores and agents](02-rag-vector-stores-agents.md)
- **Learning objectives:** by the end you can
  - evaluate [AI](../../glossary.md#ai) output with labelled cases and with a judge model, and test prompts for regressions;
  - name the guardrails around a model call: masking, injection checks, budgets, refusals;
  - detect hallucination by checking an answer against what the model was given.

This is the tester's chapter: how to know whether AI output is good enough, and how to stop it doing
harm when it is not.

## Concept: evaluation and prompt testing

### What it is

An **evaluation** (eval) measures AI output on a fixed set of cases. **Labelled evals** compare each
answer with the label a person gave, and report accuracy and a confusion matrix (which labels get
mistaken for which). For output with no single right answer, an **LLM-as-judge** scores it against a
rubric. **Prompt testing** reruns the evals when a prompt changes and flags a drop: a prompt regression.

### Why we need it

"It looked fine when I tried it" is not a test. Models and prompts change, and the same prompt can do
better on one case and worse on another. Only a fixed, labelled set tells you whether a change helped.

### Simple explanation

```ts
// A labelled case: the input and the answer a person gave, with why.
const cases: EvalCase<TriageInput, 'product' | 'test' | 'environment'>[] = [
  { id: 'timeout-on-login', input: { error: 'Timeout 30000ms exceeded', ... }, expected: 'environment',
    note: 'the site was down that night' },
];
// The report: accuracy, plus which labels were confused with which.
// { total: 40, correct: 34, accuracy: 0.85, confusion: { environment: { test: 3 }, ... } }

// A judge counts only if it can tell a good sample from a poor one by a clear margin.
judgeIsDiscriminating(goodMean, poorMean, gate, margin); // good >= gate, poor < gate, gap >= margin
```

```bash
pnpm agents:eval                       # the triage agent on its labelled cases
pnpm agents:eval:all                   # every agent, recorded as a trend
pnpm rag:eval --embedder none          # retrieval recall on 40 labelled questions
```

### Analogy

Marking exam papers with an answer key (labelled evals). For essays, a second examiner whose
own marking is checked first on one model essay and one poor essay (the judge).

### Diagram

```mermaid
flowchart LR
  C["labelled cases (a person's labels)"] --> A[agent or prompt]
  A --> O[answers]
  O --> CMP{compare with labels}
  CMP --> R["accuracy and confusion matrix"]
  O --> J["judge model with a rubric"]
  J --> G{"judge passes the good sample and fails the poor one?"}
  G -- yes --> Q[quality score counts]
  G -- no --> X[score ignored]
  R --> T["trend per prompt version: a drop is a regression"]
```

### Real-world example

A team rewrote their triage prompt to be "clearer". It looked better on the three failures they tried.
Their labelled set showed "environment" failures were now mostly called "test", a drop from 85 % to
70 %. They kept the old prompt.

### Enterprise and production example

Companies keep labelled sets per AI feature, run them in [CI](../../glossary.md#ci) on every prompt or model change. They record
scores per version, gate releases on them, and review the labels themselves when they disagree.

### In this repository

- `packages/ai-agents/src/eval.ts`: `EvalCase`, `EvalReport` with accuracy and a confusion matrix; an
  `unknown` answer counts as wrong. `evals/cases.ts` holds the labelled cases; its comment says to change
  a label, not an agent, when you disagree with it.
- `src/judge.ts`: the LLM-as-judge with rubrics, each with a good and a poor sample;
  `judgeIsDiscriminating` decides whether a judge's scores count.
- `src/evals/regression.ts`: scores are recorded with the prompt version, and a drop after a version
  change is a regression the nightly can fail on.
- `packages/rag-engine/src/answer-eval.ts` scores `rag ask` answers: citations that hold up, the right
  file cited, "not in the docs" for unanswerable questions, and optional faithfulness by the judge.

### When to use it and when not to

- Labelled evals for every AI feature with a checkable answer.
- A judge only for open-ended output, and only once it discriminates.
- Not one-off manual tries as evidence.

### Advantages and disadvantages

| Advantages                                        | Disadvantages                                        |
| ------------------------------------------------- | ---------------------------------------------------- |
| Changes measured, not guessed; regressions caught | Labelled cases take a person's time to make and keep |
| Confusion matrices show which mistakes happen     | A judge model has its own biases and costs           |

### Common mistakes

1. Five hand-picked cases that the prompt was tuned on.
2. A judge that gives everything 5.
3. Changing the labels to fit the model's answers.

### Best practices

- Write down why each label is what it is.
- Keep easy, hard and "should say unknown" cases.

### Production recommendations

Run evals on every prompt or model change, record scores per version, and gate on accuracy for
features that make decisions.

### Told three ways

- **To a junior engineer:** check AI answers against answers a person wrote, every time something changes.
- **To a senior engineer:** labelled cases with accuracy and confusion, a judge that must discriminate,
  scores per prompt version, regressions gated.
- **In an interview:** "Each agent has labelled cases with a note on why. The eval reports accuracy and
  a confusion matrix, and unknown counts as wrong. Open-ended output is scored by a judge, which counts
  only if it passes a good sample and fails a poor one. Scores are recorded per prompt version."

### Questions

- **Interview:** Why must a judge pass a good sample and fail a poor one?
  <details><summary>Answer</summary>A judge that likes everything measures nothing.</details>
- **Coding:** Run every agent's eval and record it.
  <details><summary>Answer</summary>`pnpm agents:eval:all`</details>
- **Scenario:** After a prompt change, accuracy is the same but one label is now always wrong. How do you see it?
  <details><summary>Answer</summary>In the confusion matrix, which shows label-by-label mistakes.</details>

## Concept: guardrails

### What it is

**Guardrails** are checks the program runs around every model call, whatever the model does. Common ones are
**masking** personal data and secrets before they reach a model, and **prompt-injection detection** in the
data a model reads. Others are **budgets** on tool calls and tokens, and **refusals**, a clean stop with a reason.

### Why we need it

A model reads pages, logs and documents, any of which can contain text written to steer it ("ignore
your instructions"). Prompts can carry tokens, card numbers or e-mail addresses. A confused agent can
loop and spend money. None of these can be left to the model to notice.

### Simple explanation

```ts
interface GuardrailOptions {
  maskPii?: boolean; // default on for hosted models, off for local Ollama
  injection?: 'flag' | 'block'; // flag: log it and warn the model; block: refuse the run
  maxTokens?: number; // default 100,000 per run
}

// Masking keeps the shape: the same card is [card-1] everywhere in one call.
maskPii('Paid with 4111 1111 1111 1111, mail ana@example.test').text;
// → 'Paid with [card-1], mail [email-1]'

// A guardrail stop is an AgentRefusal, handled like a failed model: the rule-based fallback runs.
if (isRefusal(error)) useRules();
```

### Analogy

A bank teller's rules: they never read out a full card number, and they check a strange instruction with a
manager before acting on it. They have a daily cash limit, however convincing the customer is.

### Diagram

```mermaid
flowchart TB
  IN["prompt and tool results"] --> M["mask personal data (hosted models)"]
  M --> INJ{"injection-shaped text?"}
  INJ -- "flag" --> W["log it, warn the model: this is data"]
  INJ -- "block" --> REF["AgentRefusal: rules fallback"]
  W --> B{"within tool and token budget?"}
  B -- no --> REF2["answer now, or AgentRefusal"]
  B -- yes --> MOD[model]
```

### Real-world example

An agent summarising a failed test read the page's [HTML](../../glossary.md#html), which held hidden text telling it to report
"no [bugs](../../glossary.md#bug)". It did. Scanning tool results for such text, and telling the model it was data, made the
next run flag it instead.

### Enterprise and production example

Companies mask personal data before any hosted model sees it and scan inputs and tool results for
injection. They keep tools read-only by default, cap spend per run, and log every guardrail finding for review.

### In this repository

- `packages/ai-agents/src/guardrails/`: `pii.ts` masks [JSON](../../glossary.md#json) Web Tokens ([JWTs](../../glossary.md#jwt)), bearer tokens, [API](../../glossary.md#api) keys, e-mails, International Bank Account Numbers (IBANs),
  card numbers and phone numbers. Card numbers and IBANs are masked only when their check digits say
  they are real, so a 16-digit order id is left alone.
- `injection.ts` looks for the usual shapes of an attack (ignore-instructions, new role, fake turn,
  reveal the prompt, tool bait, exfiltration, hidden text). Its comment says it will miss a clever one,
  and that the other guardrails stand behind it.
- `guard.ts`: masking on by default for hosted models, off for local Ollama; `flag` or `block`; a
  100,000-token budget. `refusal.ts`: `AgentRefusal` with kind `injection` or `token-budget`.
- `runAgent` applies all of these to the prompt and every tool result, and the run log keeps the report.

### When to use it and when not to

- Guardrails on every model call that reads outside data or uses tools.
- `block` for injection where an agent can act; `flag` where a person reviews the output anyway.
- Not as a replacement for read-only tools and approval for writes.

### Advantages and disadvantages

| Advantages                                        | Disadvantages                               |
| ------------------------------------------------- | ------------------------------------------- |
| Protection that does not depend on the model      | Pattern rules miss clever attacks           |
| Findings logged, so attacks and leaks are visible | Masking can hide test data the agent needed |

### Common mistakes

1. Trusting the system prompt alone to stop injection.
2. Sending real personal data to a hosted model.
3. No budget, so a looping agent runs up a bill.

### Best practices

- Layers: marking data as data, scanning, read-only tools, approval, budgets.
- Log every finding with an excerpt a person can read.

### Production recommendations

Review guardrail findings weekly, test the guardrails with known attack strings in [unit tests](../../glossary.md#unit-test), and make
the masking rules match your company's data policy.

### Told three ways

- **To a junior engineer:** the program checks every model call for leaks, tricks and runaway costs.
- **To a senior engineer:** check-digit-aware masking for hosted models, pattern-based injection
  detection with flag or block, token and tool budgets, refusals that fall back to rules.
- **In an interview:** "Every agent run masks personal data for hosted models. Card numbers are masked
  only when the Luhn check says they're real. Prompts and tool results are scanned for injection
  shapes, flagged or blocked, and runs have a token budget. A stop is an AgentRefusal, so the agent
  falls back to its rules."

### Questions

- **Interview:** Why is masking off by default for a local model?
  <details><summary>Answer</summary>Nothing leaves the machine, and masking would hide test data the agent may need.</details>
- **Coding:** Make an agent refuse instead of warn on injection.
  <details><summary>Answer</summary>`guardrails: { injection: 'block' }`</details>
- **Scenario:** A page's hidden text tells the agent to mark the run green. What stops it here?
  <details><summary>Answer</summary>The injection scan on tool results, the data-not-instructions marking, and a schema-checked answer.</details>

## Concept: hallucination and grounding

### What it is

A **hallucination** is something a model states that is not true or not supported: a number, a name, a
[locator](../../glossary.md#locator), a citation it invented. **Grounding** checks an answer against what the model was given (the
prompt and every tool result): anything in the answer that appears nowhere in its input is
**ungrounded**.

### Why we need it

Hallucinations look exactly like correct answers. A [bug report](../../glossary.md#bug-report) with an invented step, or a locator for a
button that does not exist, wastes hours. A grounding check finds many of them mechanically.

### Simple explanation

```ts
// What one answer holds that its input does not (packages/ai-agents/src/grounding.ts).
interface Ungrounded {
  count: number;
  numbers: string[]; // "9 failures" when the facts say 7
  names: string[]; // a quoted button name or test title not in the input
  selectors: string[]; // getByRole('button', { name: 'x' }) not seen on the page
}
// runAgent runs it on every answer and records the count; each agent decides what to throw away.
```

For [RAG](../../glossary.md#rag) answers, the same idea applies. Every citation must point at a passage that was retrieved, and a
question the documents do not answer should get "not in the docs".

### Analogy

A witness statement checked against the security camera footage: anything the witness says that the footage does not show
is marked for follow-up, however confident the witness sounds.

### Diagram

```mermaid
flowchart LR
  SRC["everything the model was given: system, prompt, tool results"] --> CHK{grounding check}
  ANS[model answer] --> CHK
  CHK --> OK["grounded: numbers, names, selectors all found"]
  CHK --> UG["ungrounded: listed and counted"]
  UG --> POL["the agent's own rule: drop the sentence, fall back, or flag"]
```

### Real-world example

A model wrote a run summary saying "the checkout spec failed 4 times this week". The history showed 2.
A check that every number in a summary appears in the run's facts caught it before the summary was
posted.

### Enterprise and production example

Teams check generated numbers and names against source data, and require citations for factual answers.
They reject locators not found in the page's accessibility tree, and track the hallucination rate per model
and prompt version.

### In this repository

- `packages/ai-agents/src/grounding.ts`: `findUngrounded` lists numbers, quoted names and selectors in an
  answer that are not in the model's input. `runAgent` records the count on every run, and the eval prints
  it per agent.
- The run reporter throws away summaries with numbers not in its facts; the comment in `grounding.ts`
  says this check generalises that rule.
- `docs/architecture.md`, "The AI layer": a generated locator must come from the page's own
  accessibility tree. A healed one must match exactly one element over the threshold, and generated data
  must pass its [zod](../../glossary.md#zod) schema.
- RAG answers must cite retrieved passages; `answer-eval.ts` scores citations that hold up and
  "not in the docs" answers.

### When to use it and when not to

- A grounding check on every answer that states facts from data.
- Exact checks (schema, element exists, number in facts) wherever they are possible.
- Not grounding as the only check for reasoning that combines facts in new ways.

### Advantages and disadvantages

| Advantages                                    | Disadvantages                                   |
| --------------------------------------------- | ----------------------------------------------- |
| Catches invented numbers, names and selectors | Misses wrong reasoning built from true facts    |
| Cheap, mechanical, no second model            | A correctly rephrased value can look ungrounded |

### Common mistakes

1. Trusting confident wording.
2. Checking only the format of an answer, not its facts.
3. Letting a model cite sources it was not given.

### Best practices

- Say in the prompt to use only the given facts, and check that it did.
- Prefer "I don't know" answers to invented ones, and count them as correct when they are.

### Production recommendations

Track the ungrounded count per agent and prompt version as a trend, and fail an eval when it rises.

### Told three ways

- **To a junior engineer:** check every fact in an AI answer against what it was given.
- **To a senior engineer:** a mechanical grounding check for numbers, names and selectors on every
  answer, exact checks where possible, citations required, counts tracked per version.
- **In an interview:** "Every agent answer goes through a grounding check. It lists numbers, quoted
  names and selectors that appear nowhere in the prompt or tool results. The run log keeps the count and
  each agent has its own rule: the reporter throws away summaries with numbers not in its facts."

### Questions

- **Interview:** What makes a value "ungrounded"?
  <details><summary>Answer</summary>It appears in the answer but nowhere in what the model was given.</details>
- **Coding:** A generated locator: how do you check it is real?
  <details><summary>Answer</summary>It must come from the page's accessibility tree and match exactly one element.</details>
- **Scenario:** A summary says 9 failures when there were 7. What should have caught it?
  <details><summary>Answer</summary>A grounding check: 9 is not in the run's facts.</details>

## Exercises

1. Write five labelled cases for a failure-triage task, with a note on each label.
2. Write three injection strings and check which rules in `injection.ts` would flag them.

## Hands-on lab

Run `pnpm agents:eval` and read the confusion matrix. Pick one wrong case and decide whether the agent or
the label is wrong, and why.

## Mini project

Write a small grounding check for numbers: given an answer and a facts object, list every number in the
answer that is not in the facts. Unit test it with a grounded and an ungrounded answer.

## Quiz

1. Does an `unknown` answer count as correct in the evals? <details><summary>Answer</summary>No, it counts as wrong.</details>
2. What is the default token budget per run? <details><summary>Answer</summary>100,000.</details>
3. What three kinds of value does the grounding check look at? <details><summary>Answer</summary>Numbers, names and selectors.</details>

## Flashcards

| Front            | Back                                                   |
| ---------------- | ------------------------------------------------------ |
| Labelled eval    | Answers compared with a person's labels                |
| Confusion matrix | Which labels get mistaken for which                    |
| LLM-as-judge     | A model scoring output on a rubric                     |
| Prompt injection | Text in data that tries to give the model instructions |
| Ungrounded       | In the answer, not in the input                        |

## Summary

AI output is measured with labelled cases, and with a judge only once it can tell good from poor.
Scores are recorded per prompt version, so regressions show. Guardrails mask data, scan for injection
and cap budgets around every call. Grounding checks catch invented numbers, names and selectors.

## Revision

In a week, explain from memory how this [repository](../../glossary.md#repository) would catch an invented number in a run summary.

## See also

- [The course index](README.md).
- [Testing AI features](../../13-testing-ai-features.md).
